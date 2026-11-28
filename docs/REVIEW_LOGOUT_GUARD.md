# Defensive static review — logout guard and trial cancellation on anonymization

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Baseline: `pilot/impl-int-18-1` / `af233b8de796563923a0dcc932ea8c01c846ae96`. Docs only; source and existing assertions inspected, no execution or production data. HOLD = preserve a safeguard that holds on static inspection within its stated scope; LIMITATION = coverage, operational or policy boundary; BLOCKER = do not certify the affected security/privacy guarantee for production until addressed and verified. Labels are review proposals, not owner decisions. No new rule or earlier decision is changed by this document.

## Existing decisions and reuse

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- Logout: `docs/DECISIONS_CONSISTENCY.md:180` records the change from `src/modules/core/module.ts:32` at `07f0248209a3dda9b6fcec95905769060edf0443` (account.self) and old `core/auth.ts:410–416` (handler already recognized partial sessions). The current exception allows revocation before MFA completion without providing account access. Preserve this narrow improvement, secure cookies, required MFA and CSRF (`CLAUDE.md:434–436`); idle timeout/logout-all are separate proposals (`docs/SESSION_IDLE_OPTIONS.md:14–16,41–44`).
- Trials: `docs/DECISIONS_CONSISTENCY.md:179` records the supersession of blanket status preservation in `src/modules/trials/handlers.ts:34–44` at that same old SHA. Current :34–36 limits the change to future booked trials. Preserve historical dates/statuses outside that predicate, clear personal plans, release unusable reservations. `CLAUDE.md:90`, `docs/OWNER-DECISIONS.md:755,767` and `TASKS.md:47,59` already cover erasure and merged ancestry. No owner approval or change to accounting logic is inferred.

## 1. logout_session

### L1 — HOLD: narrow revocation-only authorization

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

The route alone is public_guarded with logout_session, JSON media, and the core registration includes the actual guard (`src/modules/core/module.ts:26–35,58`). Registry rejects absent/unknown/unimplemented guards (`src/worker/registry.ts:83–101`). The guard retains account.self for a resolved full user, rejects a service principal and Authorization-header requests, or independently verifies a valid partial session and active user (`core/auth.ts:412–422,154–175`). Full principal resolution still requires full stage, expiry/version, active user, teacher conditions and mandatory role MFA (`:72–104`). The guard does not promote the partial session or grant an authorization object (`src/worker/rbac.ts:5–15`, `app.ts:111–115`). This supports revocation without broadening other protected routes. Existing sequential regression: `test/auth-logout-mfa.test.ts:11–37` and `test/auth.test.ts:47–54`. Preserve.

### L2 — HOLD: CSRF, body validation and login lock separation

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/contracts/module.ts:13–18` exempts only webhook_signature; `src/worker/app.ts:83–89,111–137` checks origin and runs the nonexempt guard before body parsing and handler. `src/worker/csrf.ts:8–19` preserves same-origin semantics for cookie requests; service CSRF exemption does not grant logout. Logout is not under login_rate_limit (`core/module.ts:26–34`, `core/auth.ts:181–196,410–428`). Valid zero-byte logout compatibility is limited to this route; other bodies are validated before the handler. Existing tests: `test/auth-logout-body.test.ts:19–42`, `test/auth-logout-mfa.test.ts:22–27`, `test/public-guarded.test.ts:49–70,75–79`. No real browser, proxy or D1 test run here.

### L3 — HOLD: session-specific soft revocation and cookie clearing

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`core/auth.ts:154–165,216–223,423–429` looks up the current cookie, soft-deletes its session and commits before `core/api.ts:86–91` clears the cookie. It does not consume a password/TOTP code or revoke all sessions. The cookie uses the same __Host name, path, Secure, HttpOnly and SameSite attributes with Max-Age=0 (`core/auth.ts:58–62`, `src/contracts/api.ts:13–19`). Tests above pin sequential revocation and rejection of replay, not a concurrent guarantee. Preserve the scope: no global auth_version bump for a single-device logout without a separate decision.

### L4 — BLOCKER: revocation versus in-flight MFA upgrade is not fenced

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Static concurrency gap: logout changes the session row but not the user's auth_version (`core/auth.ts:216–223,423–428`); the MFA upgrade relies on a previously read session and creates a fresh full session (`:324–345,378–400`). No commit-time requirement that the originating partial session is still live was found in these upgrade paths. The current INSERT trigger checks the user's version/active state (`migrations/0009_auth_version.sql:8–13`), and the TOTP trigger enforces monotonic codes (`0006_totp_replay_guard.sql:1–6`); neither is a proof of revocation ordering for the originating session. Existing `test/auth-version.test.ts:96–136` checks account-version/reset races; `test/auth-logout-mfa.test.ts:25–31` is sequential. The promise that a successful logout prevents an outstanding MFA upgrade therefore cannot be certified. This is a source-derived missing invariant, not a reproduced incident.

Defensive follow-up proposal: reuse transaction assertions and the existing session/version checks to make MFA completion depend atomically on the originating live session, including relevant stage, expiry, identity and version. Review both partial stages and enrollment state transitions; define the concurrent completion/revocation semantics, preserving single-session scope. No change to MFA requirement, global logout policy or test expectations here. Require reviewed synthetic concurrency coverage before production sign-off for this guarantee.

### L5 — LIMITATION: failure/replay and client presentation

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

An absent/invalid session yields 401 without cookie clearing (`core/auth.ts:420–422`, `core/api.ts:87–90`, `test/auth-logout-mfa.test.ts:33–37`). A previously authorized request may reach the handler after session state changes; `logout` rereads the session and can return without a write (`:423–429`). This does not imply that all concurrent requests are revoked. The authenticated shell currently suppresses logout errors and clears local state (`src/web/App.tsx:64–73`); the partial MFA Login screen only offers submit/confirm, not a cancel/logout action (`src/modules/core/ui/Login.tsx:17–40,75–85`). API capability is not proof of a complete user-facing sign-out flow. Recommend explicit distinction between local exit and server-confirmed revocation, and an accessible partial-session cancel flow after separate review; no UI changes here.

### L6 — LIMITATION: partial logout audit identity

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

For a partial session the dispatcher principal remains null by design; actorOf(null) is user:anonymous and userId is null (`src/worker/app.ts:31–34,83–98,111–115`). The audited update identifies the session row (`core/auth.ts:216–223`, `src/worker/tx.ts:83–95,230–236`). Attribution to the verified user is indirect through the session record; do not describe it as full authenticated actor attribution. Preserve no-promotion boundary. Review nonpersonal audit attribution separately; never include a cookie/token, TOTP code or secret. `test/auth.test.ts:241–250` covers secret exclusion generally; no dedicated assertion for partial logout actor found in the cited logout tests.

## 2. Cancel trials on family.anonymized

### T1 — HOLD: precise status and time scope, history retained

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/modules/trials/handlers.ts:37–57` selects rows for the family and merged ancestors (`families/queries.ts:135–141`). Cancellation predicate is booked, not soft-deleted and starts_at strictly later than event.at. Dates are canonical UTC in `migrations/0014_trials.sql:10–13`; no starts_at/duration/child/teacher update occurs in cancellation. At/equal or past the cutoff, nonbooked and deleted rows are not cancelled by this predicate. Plans needing erasure can still be cleaned. This is deliberately not a historical attendance rewrite. `test/trials.test.ts:744–782` covers merged-family plan/audit/task redaction of an attended trial; it is not a direct assertion of the new future-booked predicate.

### T2 — HOLD: cancellation writes, guards, tasks and reservation release

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`trials/handlers.ts:50–56` checks the row's updated_at/nondeleted state, booked/future predicate and family identity before changing status and staging trial.cancelled. `src/worker/tx.ts:104–124,213–227` batches assertions and writes; `src/worker/outbox.ts:75–88` commits the handler effects and completion marker together. A stale snapshot is not silently accepted. `trials/keys.ts:15–16`, `trials/queries.ts:29–48,82,163–166` and `src/worker/teacher-busy.ts:33–34,93–99` establish that cancelled is not a busy status: this trial's reservation ceases to block after the cancellation commit (other bookings/availability may still prevent use). `tasks/module.ts:22,28` registers both relevant handlers; `tasks/handlers.ts:70–76,132–134,211–218` cancels pending trial tasks, suppresses new contact work for opted-out families and cleans family tasks/notifications. New/rebook placement is checked separately (`trials/service.ts:302–318,391–406`; `0014_trials.sql:35–44`); `test/d19-d17.test.ts:107–114` pins refusal of erased-family booking. Preserve.

### T3 — BLOCKER: erasure acknowledgement is not a privacy completion barrier

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Family anonymization commits the event and family writes, then returns its own redaction result (`families/service.ts:759–793,796–810`). Other modules run asynchronously through `worker/app.ts:99–108` and `worker/outbox.ts:75–104`. The trial handler clears plans later; trial views currently apply role/assignment hiding but no family-erasure read predicate (`trials/service.ts:130–158,162–164`). Therefore an erased family's stored report plan is not guaranteed hidden or cleaned at the instant the family request acknowledges success, even for otherwise authorized readers. The migration's report-plan UPDATE restriction (:40–44) does not itself erase old contents. No actual exposure was tested; this is a missing privacy-completion guarantee in the reviewed source.

Defensive proposal: define erasure pending/completed semantics and ensure authorized reads do not present personal plans of erased families during cleanup, reusing canonical family scope and erasure checks. Confirm completed handler effects before declaring privacy completion; retain status/financial/history facts and existing role grants. Verify delayed/failed processing and recovery before real erasure sign-off. Do not treat a successful HTTP response as proof of completed erasure across modules. No new permission or retention rule here.

### T4 — LIMITATION: delayed handler, event cutoff and competing state changes

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

The event timestamp is recorded when emitted (`src/worker/tx.ts:74–76,127–150`), not necessarily identical to the earlier family request timestamp written to anonymized_at (`families/service.ts:736,765–770,792`). Retry of the same event preserves event.at (`outbox.ts:56,71`); repeat erasure may emit a new event. The current handler uses the original event's cutoff but current booked status. A competing legitimate attendance/state update before handler completion can make a row ineligible, since `trials/service.ts:423–445` uses trial state/version and `:215–220` assignment scope, not an erasure status fence for attendance. This is not a claim that attendance data should be overwritten. Define which committed state wins under delayed erasure; if the policy requires every trial booked at original erasure to be cancelled regardless of later state, that stronger guarantee is not established. Do not retroactively recategorize attended/no_show without explicit review. Keep UTC strict comparison and add boundary/retry/competition cases.

### T5 — LIMITATION: merge and replay, non-atomic redaction helper, workload

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

The ancestry query reaches source cards before their trial rows are moved; the merge handler resolves the current canonical target, asserts its state, moves rows and emits a separate audit-redaction event if needed (`trials/handlers.ts:14–31`, `families/queries.ts:135–164`, `core/handlers.ts:15–25`). The family merge service rejects already erased endpoints and checks liveness in its batch (`families/service.ts:616–625,642–645`). These are useful protections; no end-to-end proof of all merge/erasure orderings here. Trial audit redaction is called before the owning handler batch (:42–49), with separate committed pages and receipts (`src/worker/audit-redaction.ts:101–129,134–161`). Completion marker and cancellation effects are atomic with each other, not with all prior audit-redaction pages. Retry can add receipts; do not assume one audit row per erasure or strict all-or-nothing across tables. The handler reads all matching trials and stages per-candidate writes/events; no explicit bounded cancellation batch at :42–57. Real D1 CPU/batch capacity and delayed/terminal outbox recovery remain unverified. Preserve existing redaction helpers and retry policy; measure synthetic worst-case supported family histories before proposing any change.

## 3. Written acceptance cases — not run

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Reuse existing suites and harnesses rather than replacing tests. Every case below is a proposal for verification, not a new behavior already approved or executed.

| Case | Existing starting point | Expected defensive acceptance |
|---|---|---|
| Logout authorization | `test/auth-logout-mfa.test.ts:11–37`, `test/auth.test.ts:47–54` | Both valid partial stages and full session can revoke only their own session; protected routes remain inaccessible to partial sessions; missing/expired/version-invalid credentials and service credentials are rejected; no other active session invalidated. |
| Logout origin and media | `test/auth-logout-body.test.ts:19–42`, `test/auth-expiry.test.ts:21–65` | Preserve existing accepted bodyless forms and generic failure results for invalid input/origin; a login-rate lock does not prevent revocation of an otherwise valid session. |
| MFA concurrency | `test/auth-version.test.ts:96–136` and logout suite | After a reviewed fix, verify atomic live-source-session precondition for both partial stages under concurrent logout/completion; no unintended full session, partial privilege promotion or secret in audit. Test specification only; no exploit reproduction. |
| Erasure status matrix | `test/trials.test.ts:744–782`, `test/families-anonymize.test.ts:99–118` | Synthetic booked future/past/equal-cutoff, attended/no_show/rescheduled/cancelled and soft-deleted rows: preserve all dates; only eligible booked rows cancelled; plans/audit erased as applicable; verify emitted cancellation count and reservation release without assuming all teacher time is free. |
| Delayed/merged/replayed events | `test/outbox.test.ts`, `test/families-anonymize-retry.test.ts:40–59`, `test/d19-d17.test.ts:71–114` | Verify original cutoff on retry, merged ancestry, stale-row conflicts, no duplicate cancellation effect, eventual audit/tasks cleanup; decide documented competing-state semantics before asserting more than the existing predicate. |
| Privacy completion | `test/trials.test.ts:744–782`, existing privacy/outbox suites | After reviewed remediation, personal plan is not visible during pending erasure; completion is accurately represented under delay/failure/recovery; preserve existing grants and retained history. |

**Disposition:** retain both intended narrow changes, but L4 and T3 block certification of their stronger production guarantees. T4 requires policy clarification if stronger cancellation semantics are desired; remaining limitations need review and evidence. This does not block continued fictional-data pilot work. No source, tests, CI or migration changes, no new dependency. Tests/typecheck/runtime/D1/browser: **not run**. Counts and findings are static review judgments, not observed incidents or independent human security review.

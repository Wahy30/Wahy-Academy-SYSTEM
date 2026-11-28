# Defensive static review — MFA revocation fence

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Base: `pilot/impl-int-23-1` / `f12091c45e608c422a525534d7d9b28cb3b3a48a` (the specific task base, superseding the generic int-18-1 preamble). Docs only, fictional acceptance specifications. HOLD = bounded source-supported safeguard; LIMITATION = scope or evidence boundary; BLOCKER = do not certify the named stronger guarantee until reviewed and verified. No runtime verification, real credentials, production access or independent human review.

## Existing decisions and scope

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Read CLAUDE.md:434–436, TASKS.md:25–27,58–59, docs/OWNER-DECISIONS.md:803–813 (P12), docs/LOCKOUT_OPTIONS.md:11,14,16 and docs/REVIEW_LOGOUT_GUARD.md:34–40 (L4). L4 on the earlier int-18-1 snapshot identified the missing originating-session fence. Current `src/modules/core/auth.ts:326–334` adds it: a meaningful narrow improvement because per-session revocation no longer relies solely on the account-version trigger. Reassess L4 for this newer SHA, not a retroactive correction to the historical review. Preserve required MFA, session-specific logout, replay protection and rate limits; no owner approval or policy change. TASKS.md:58 already records the separate optional full-session enrollment hardening backlog.

## M1 — HOLD: the partial-session fence precedes all staged writes

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/modules/core/auth.ts:326–334` queues an assertion of the originating partial session's existence, observed stage, nondeleted status and expiry at both the request time and database execution time. `verifySecondFactor` (:338–351) and the partial branch of `enrollConfirm` (:383–405) call this helper and commit through commitTotpStep with partialUpgrade=true.

The order of method calls is not the execution order: `src/worker/tx.ts:83–95` stages writes with audits; :103–110 appends assertions to a separate guards array; :213–227 submits one D1 batch with guards first, then statements. The guard uses an INSERT into tx_guards only when its SELECT finds no row; NOT NULL constraint rejects that insert (`migrations/0007_families.sql:5–10`). No guard row is persisted. On the intended atomic D1 batch contract, a failing fence prevents all staged business writes/audits. A later failing statement also rolls back the batch; no separate MFA success commit was found. This is source reasoning under the documented D1 contract, not a measured production transaction.

| Partial completion effect | Verify | Enroll confirm |
|---|---|---|
| User MFA state | totp_last_step and updated_at (:347,354–360) | pending-to-enabled secret transition, pending cleared, step/updated_at (:393–400) |
| Login failure state | username reset only (:348,146–151) | username reset only (:401,146–151) |
| Sessions and last login | revoke originating session, new full session using original auth_version, mark login (:326–334,201–223,286–289) | same via :402–405 |
| Audit | each staged write gets its audit (tx.ts:83–95,230–240) | same |

All effects in the table are uncommitted on fence failure; the prior independent logout transaction remains committed. No new full cookie is returned on thrown commit error (core/api.ts:67–70,80–83). Do not claim all auth side effects globally disappear: prior login/enroll-start operations are separate transactions, and invalid-code handling records failures independently (:291–294). The IP counter is not reset on successful MFA. Failed partial fence is not itself a bad-code increment. Rejected request logging is structured Worker logging, not a committed business audit (worker/app.ts:37–59,138–159).

## M2 — HOLD: original account version remains independently enforced

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`auth.ts:154–175` initially checks live session/version and active user; :329–332 retains the original session version for creation. `migrations/0009_auth_version.sql:8–13` requires the new session's version to match an active nondeleted account. That is the account-level defense in addition to the session-level fence. The fence itself checks ID/stage/liveness/expiry, not every identity and authorization predicate; do not misdescribe it as a complete repeat of principal resolution. `auth.ts:91–104` still checks full stage, account/session version, mandatory MFA and teacher eligibility on subsequent protected reads. Preserve both layers. Existing `test/auth-version.test.ts:24–45,96–136` covers account changes and version rejection; `test/auth-logout-mfa.test.ts:11–37` covers sequential logout. The stronger simultaneous behavior in the opposite commit ordering and in-flight authorized requests is outside the narrow revocation-before-upgrade guarantee. No global logout policy proposed.

## M3 — LIMITATION: generic transaction conflict classification

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`tx.ts:23,218–224` maps a tx_guards NOT NULL violation to ApiError(conflict, 'record changed since you loaded it; reload'). `auth.ts:313–322` checks the exact error class/code/message when partialUpgrade is true, not a fence-specific error identity. **Yes, another assertion/expect conflict with that same mapping in the same partial-upgrade batch would also become 401 login again.** Current scan of auth.ts found exactly one tx.assert (:329), no tx.expect, and the inspected staged helper calls do not add another guard. This is a maintainability/diagnostic limit, not evidence that another guard is currently misclassified. A different conflict message or raw TxError does not qualify; the teacher-overlap mapping at tx.ts:222 is distinct.

| Error category | Existing mapping |
|---|---|
| Fence or same generic guard conflict, partialUpgrade=true | 401 login again |
| auth_changed | 401 login again (including nonpartial commit path) |
| totp_replay | 401 invalid code; first catch check |
| Other ApiError(conflict) | Unchanged 409 unless separately matched |
| Unexpected non-API DB/Tx error | Propagated; generic HTTP 500 at app boundary |

References: auth.ts:297–322, src/contracts/api.ts:54–65, worker/app.ts:56–63,139–145. Mapping relies on TxImpl's DB error recognition and literal string contract. Preserve fail-closed behavior; propose a reviewed typed internal cause if more guards are added, without exposing guard details or changing unrelated error contracts. Add exact-status/body assertions and unrelated-error coverage. No need to change general RBAC or relax the fence.

## M4 — HOLD: expiry checked on both clocks; LIMITATION is separated below

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`auth.ts:154–165,329` uses strict expiry comparisons at read/request time and fresh SQL execution time, with both conditions required. Equality is expired; a past expiry on either clock is rejected. Sessions are generated with UTC ISO strings using Date.toISOString and fixed lifetimes (:17–19,201–213); SQLite strftime format at :329 is UTC with fractional seconds. Under canonical timestamps and functioning clocks, these comparisons close the ordinary request-to-guard expiry gap. The check is at guard execution, not a promise about final response delivery or the exact commit instant. `test/auth-expiry.test.ts:38–66` covers expiration before requests and valid upgrade, not both-clock edge cases at execution.

## M5 — LIMITATION: time representation and verification instant

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

The route constructs a JavaScript Date after body parsing (core/api.ts:67–68,80–81); auth.ts:344,390 passes that time to verifyTotp (src/shared/totp.ts:3–6,44,64–73), and :329 additionally checks the live expiry against database time. This does not reverify TOTP at execution time. Full session creation, mfa_at and last_login_at use the captured request time, not fresh SQL time (:201–211,286–289,332–333). Cookie Max-Age and the stored expiry can consequently differ in effective remaining duration after response latency; protected reads enforce stored expiry. Clock skew can cause conservative rejection; the two checks are not a proof that both clocks are synchronized. `migrations/0005_auth_users.sql:23–38` declares expires_at TEXT NOT NULL without a canonical-format CHECK in that definition. The review assumes application-generated canonical timestamps, not arbitrary historical or externally inserted values. Verify schema/data invariants, equality boundaries, millisecond ordering, skew, delayed batch and real D1 clock behavior using synthetic fixtures; no clock tolerance, TTL or TOTP-window change proposed. Do not certify exact commit-time or real-time expiration beyond the predicate.

## M6 — HOLD: replay ordering remains atomic

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Verify checks the read last step before staging (auth.ts:344–347, src/shared/totp.ts:64–73); enrollment validates pending secret with no prior-step filter at the application check (:389–390), while its write still invokes the existing monotonic DB trigger (`migrations/0006_totp_replay_guard.sql:1–6`). The trigger rejects non-increasing nonnull steps; NULL reset is deliberately permitted. Guard statements execute before any TOTP update. Therefore a failed fence takes precedence over a replay rejection that would otherwise arise from the later write; a live-origin batch reaching the monotonic trigger still fails atomically on replay. If no step is accepted at initial verification, failCode runs separately (:291–294); do not conflate that path with commit-time replay rejection. Error mapping is M3. No promise of identical internal causes or message for every concurrent failure; external failures remain unauthorized when mapped as above. `test/auth.test.ts:79–115` covers sequential and concurrent replay (separate partial sessions) and monotonic DB constraint. Existing replay test's exact invalid-code expectation should remain for its existing scenario; do not rewrite it to accept all errors. No replay protection removed.

## M7 — BLOCKER: optional full-session enrollment is outside this fence

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Scope difference: partial verification and partial enrollment confirmation use upgradeSession; full-session optional enrollment confirmation does not (auth.ts:383–412). TASKS.md:58 already records missing auth-version commit-time hardening on that branch. It updates MFA state, revokes other sessions and updates the current session; no originating live-session assertion was found there. The user_sessions INSERT auth_version trigger cannot by itself protect an update-only path. Enrollment start also performs a separate pending-state write without this fence (:364–381). The current change therefore does not certify that all enrollment-related mutations stop when the originating authentication is invalidated. This is an existing broader lifecycle boundary, not a regression in the new partial-upgrade fence or a demonstrated incident. Separately review the pending enrollment state identity and live authorized session/version preconditions for every enrollment state transition, preserving valid optional enrollment and existing reset/revocation policy. Do not use the partial-upgrade result as proof of all MFA flows. No concrete race reproduction or new authorization behavior included.

## M8 — LIMITATION: existing race coverage does not pin every rollback field

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Read `test/auth-mfa-revoke-race.test.ts:10–50` on this exact base: two fixtures (verify/enroll) check originating session revocation without version bump and no newly active full session or cookie. The assertions at :41,44–50 allow 401/403/409 for rejection and exclude invalid-code misclassification, but do not require the exact new 401/login again contract, inspect total full-row count, snapshot TOTP/enrollment state, username/IP counters, last_login_at or failed-upgrade audit deltas. Thus M1's full rollback is inferred from the batch implementation, not comprehensively pinned by this test. Existing auth-version and replay tests provide related evidence, not a replacement for precise state assertions. Keep those tests unchanged. No execution or reviewer run result supplied in this task.

## Written acceptance cases — not run

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Reuse auth-mfa-revoke-race, auth-version, auth-expiry, auth-logout-mfa, auth-atomic-counter and auth.test with the existing auth harness. Written specifications only; no executable files added or edited for docs-only scope. Synthetic state only; compare committed effects, not staged in-memory counters.

| Case | Expected defensive acceptance |
|---|---|
| Partial verify and enroll rollback | Existing revocation regression plus exact 401/login again, no new cookie or full row, no change to step/enrollment state, username/IP counters, last_login_at or MFA-success audit beyond independently committed operations. Include a nonzero fictional counter to prove reset rollback. |
| Error classes | Use isolated unit-level guard/commit fixtures to pin generic conflict mapping, nonpartial behavior, replay/auth_changed mappings and distinct error propagation without exposing internals in HTTP. |
| Expiry | Valid canonical timestamp, equal/past expiry and expiry between read and execution; both partial stages, no successful effects on expired session; verify Worker/DB clock assumptions and stored vs cookie TTL on real D1. |
| Replay | Preserve existing separate-session replay and DB monotonic assertions; verify source-liveness guard precedence and complete rollback, without relaxing invalid-code expectations for the existing test. |
| Enrollment lifecycle | Reuse optional enrollment and reset coverage; after separately reviewed hardening, assert current authenticated enrollment state is required for state changes and preserve existing optional/required MFA flows. |
| Scope and operations | Verify no global version bump for single-session logout, original version check, active user/teacher checks and no partial principal access; check nonpersonal audit and no raw credentials in response/logs. |

Disposition: **4 HOLD, 3 LIMITATION, 1 BLOCKER** (M7, broader enrollment lifecycle certification only). The former L4 missing partial-origin fence is now addressed in source for the stated ordering, subject to D1 semantics, timestamps and tests; not an independent sign-off. Preserve the new fence, address the existing full-session enrollment backlog and strengthen precise regression coverage before production security certification. No prior decision, source, executable tests, migration, workflow or dependency changed. Tests/typecheck/runtime/real D1: **not run**.

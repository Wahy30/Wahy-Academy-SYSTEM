# Session idle timeout and sign-out-everywhere — options
<!-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it -->

**Proposal, unconfirmed by owner.** اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك

Review baseline: `pilot/impl-int-10-1` (`07f0248209a3dda9b6fcec95905769060edf0443`). Documentation only. No changes to authentication, permissions, configuration, schema, UI, dependencies or deployment. All durations below are illustrative proposals, not approved production values.

## 1. Current behavior (source inspection)

| Area | Existing behavior and reference |
| --- | --- |
| Absolute session lifetime | Full sessions expire 12 elapsed hours after issuance; pending MFA/enrollment sessions expire after 10 minutes. `src/modules/core/auth.ts:17–19,200–215`. Cookie Max-Age follows the session lifetime (`auth.ts:56–62`); MFA upgrade issues a new full session (`auth.ts:324–330`). |
| Server enforcement | Full-session resolution requires expiry strictly greater than the current instant, matching auth_version, an active/nondeleted user and existing teacher eligibility and MFA conditions (`auth.ts:72–105`). Partial-session routes independently check expiry (`auth.ts:153–166`). |
| Idle activity | No independent last-activity field or idle timeout. `user_sessions.updated_at` is a lifecycle timestamp, not evidence of activity; see `migrations/0005_auth_users.sql:23–38`, `auth.ts:218–247,403–404`. No sliding renewal was found. |
| Single sign-out | Existing POST /api/auth/logout ends the current session and clears the cookie; `core/module.ts:32`, `core/api.ts:84–89`, `core/auth.ts:410–418`. |
| All-session revocation | Existing `revokeAllSessions()` increments users.auth_version and revokes session rows in the same transaction; an optional current-session exception is supported (`auth.ts:229–248`). Password/2FA resets and role/active changes use it; own password change keeps the current session (`users.ts:123,131–176`). The version guard prevents a stale in-progress login from creating a valid session (`migrations/0009_auth_version.sql:1–13`, `test/auth-version.test.ts:11–65`). |
| UI and settings | Account currently offers password change and MFA enrollment, not idle or sign-out-everywhere controls (`core/ui/Account.tsx:23–64`). Settings only handles stage labels (`core/ui/Settings.tsx:11–41`); registry explicitly excludes configurable security invariants (`src/config/registry.ts:1–2`). |
| API tokens | Bearer service tokens are separate from user sessions (`auth.ts:74–90`, `migrations/0005_auth_users.sql:40–50`); this proposal does not change their expiry or rotation. |

Existing policy references: `CLAUDE.md:433–440` requires expiring sessions, secure cookies, MFA and CSRF; `TASKS.md:33` records expired-session cleanup as future work; `docs/OWNER-DECISIONS.md:40,765–775,815–825` preserves security invariants and leaves retention and sensitive settings authority open. No new owner decision is inferred. No recorded policy is superseded by this document.

## 2. Idle timeout alternatives
<!-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it -->

Keep the absolute 12-hour cap and partial-session 10-minute cap for every option. An idle deadline is additional, never a sliding replacement of the absolute expiry. Compare server UTC instants, not local calendar or Cairo wall time.

| Option | Security and usability | Implementation / operational cost |
| --- | --- | --- |
| A. Keep absolute expiry only | Current behavior. No earlier automatic lock on an abandoned workstation. | None; no new storage, reads or writes. |
| B. Browser-only inactivity timer | Useful warning/lock screen; not a server security boundary and cannot reliably enforce expiry across tabs/devices or direct API requests. | Low UI effort, zero extra D1 writes; browser sleep, clock changes and multi-tab synchronization need handling. |
| C. Server idle tracking on every authorized activity request | Accurate last recorded activity, but background polling can count as activity unless explicitly excluded. | Medium/high; one additional D1 update per qualifying request, potential audit growth and contention; no change to absolute lifetime. |
| D. Server idle tracking with throttled foreground activity | Server-enforced idle deadline with bounded write frequency. Browser reports meaningful foreground activity; unattended polling does not refresh it. Granularity may expire a session slightly earlier than the user's last unreported action. | Medium; one session column, guarded activity action, checks in core, small UI changes and tests. Additional writes bounded by activity interval per session; no new infrastructure. |

For option D, illustrative values for review: 30-minute idle timeout and a 5-minute persisted-activity interval. For a continuously active session, the rough upper bound is 12 activity updates per hour, excluding login/revocation and audit/guard overhead. A request on every interaction would instead scale with the number of qualifying requests. These are illustrative workload bounds, not measured performance or a pricing quote. D1 rows read/written, audit growth and Worker CPU must be measured on staging; no paid service, new dependency or extra storage product is proposed.

## 3. Sign-out-everywhere alternatives
<!-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it -->

| Option | Semantics | Cost |
| --- | --- | --- |
| A. Keep current actions | Logout this device; password change revokes other sessions; owner resets revoke all. No independent all-device action. | None. Password change is unnecessary friction when only session revocation is wanted. |
| B. Self-service sign out everywhere | Reuse revokeAllSessions with no exception. All full and partial sessions of the requesting user, including the current one, become invalid. | Low: one core action, account UI confirmation, tests. One version bump and revocation update over that user's session rows, plus existing audit. No per-request extra writes. |
| C. Sign out other devices | Reuse revokeAllSessions with the current full-session ID as exception. | Low/medium: current-session lookup and guarded exception; UI must clearly distinguish it from signing out everywhere. |
| D. Per-device session management | List sessions and revoke selected ones with explicit user scope and minimal metadata. | Medium/high: list and revoke routes, UI and privacy controls; additional reads and per-action writes. Separate design needed for race-safe targeted revocation; unnecessary for the first release. |

For B/C use the existing authenticated self-account permission, require a full human session and derive user identity on the server. Do not let service tokens or request-supplied user IDs invoke cross-account revocation. Preserve existing same-origin write guards, version fencing, transactions and audit. For B clear the current cookie only after successful commit, then return to login. An explicit confirmation is proposed; whether to require recent MFA/password reauthentication is an owner/security-review decision. A replay after successful all-device revocation may be unauthorized because the caller is now signed out; do not weaken authorization for replay. Existing owner administrative reset actions remain unchanged.

## 4. Recommendation (one combined option)
<!-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it -->

Adopt **D (server-enforced idle timeout with throttled foreground activity) + B (self-service sign-out-everywhere)**, subject to owner approval of durations and migration. Start with the illustrative 30-minute idle and 5-minute activity interval, retaining the absolute 12-hour full-session and 10-minute partial-session limits. Keep these as reviewed security policy rather than a normal mutable settings preference; do not add an editable setting before approval under P13. This balances unattended-device protection, staff usability and D1 write load, while reusing the current revocation foundation.

Implementation boundaries for a later, separately approved task:

- Core owns session activity. Add a distinct server-written activity instant rather than repurposing updated_at. Initialize at full-session issuance/upgrade; check idle expiry alongside all existing full-session authentication checks, including account actions using findSession. Partial sessions remain subject to their existing fixed TTL.
- Prefer a bounded authenticated foreground-activity POST (proposed endpoint name only, e.g. /api/auth/activity) instead of making unrelated GET routes write to D1. Existing `src/worker/app.ts:79–94` resolves the principal before authorization and creates a read-only transaction for GET; `app.ts:143–154` audits successful write requests. Reuse Core transaction ownership, existing guards and audit, accounting for no-op heartbeat audit overhead. Do not silently exempt activity writes from auditing or introduce writes before authorization. A quiet tab, polling, hidden refresh and mere visibility are not proof of human activity. A client signal is not proof against someone holding a stolen credential.
- Server time only; a stale, revoked, expired, version-mismatched or otherwise ineligible session must not be refreshed or resurrected. Concurrent activity must not move the stored timestamp backwards or extend absolute expiry. No raw credential, IP, device fingerprint or activity text in the new audit records.
- In the account screen propose “تسجيل الخروج من كل الأجهزة” with confirmation that this device is included. Reuse existing session-expired handling (`src/web/api.ts:25–47`) and ensure the application clears authenticated UI state after successful sign-out. A 401 from another device's next protected request should trigger re-login; do not promise instant remote-screen blanking or cancellation of work already authorized/in flight. No automatic replay of an uncertain mutation.
- Explain idle expiry and unsaved-work consequences in Arabic. A local warning can improve usability but is not the authority; no extension merely for displaying a warning. Define cross-tab behavior and background/sleep handling; no raw session tokens exposed to JavaScript.
- Migration choice is open: require re-login for preexisting sessions or explicitly grandfather them only until their existing absolute deadline. Do not infer recent activity from updated_at, silently extend old sessions, or backfill with now as though the user acted. Retention cleanup and service-token expiry are separate proposals.

## 5. Acceptance checks for implementation (not executed)
<!-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it -->

Use existing real-auth HTTP harness `test/support/auth-harness.ts`, auth/version tests and fictional users only. Verify with a controlled clock: before/at/after idle and absolute deadlines; partial MFA unchanged; activity throttling; background polling and rejected requests do not refresh; cross-tab concurrency; old-session migration; logout-all across two full sessions and a partial session; unrelated users and service tokens unaffected; missing/expired cookie, CSRF, stale auth_version and teacher/MFA guards remain enforced; concurrent login and activity cannot revive a revoked session. Verify UI returns to login and does not auto-replay writes. Measure actual D1/Worker costs on staging, including audit and no-op requests. No test or typecheck run for this documentation-only change.

## 6. Owner questions

Approve or revise the idle duration, activity interval and definition, warning/unsaved-work behavior, treatment of existing sessions, all-device confirmation/step-up, and measured resource budget before implementation. No legal owner approval, production change, cost commitment or deployment is asserted.

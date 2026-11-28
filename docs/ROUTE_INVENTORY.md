# HTTP route inventory — Wahy Academy

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Source snapshot: `pilot/impl-int-15-1`, `8f1c90d3c945db6e971c021bd3fd1424c54c8012`. Static inventory of the checked-in module declarations, not an assertion that the application was deployed, that routes are reachable in production, or that a permission alone authorizes all operations. Money logic: reviewed by ChatGPT only, not an independent human review. No new route, permission, media rule or financial policy is proposed here; existing rules remain unchanged.

## 1. Registered HTTP declarations

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Method: enumerated the ten `src/modules/*/module.ts` files from the base tree and read their `def.routes` arrays in order. The inventory was generated from those literal entries (not from historical docs). All ten are listed in `src/worker/modules.ts:3–16`; `src/worker/index.ts:8–9` builds the runtime, `src/worker/registry.ts:74–101` checks route declarations/handlers/permissions and duplicates, and `src/worker/app.ts:77–80` prepends the `API_PREFIX='/api'` (`src/contracts/api.ts:6–7`). Count is by unique method + declared path, not number of path patterns or UI screens. Implicit framework behavior, unmatched routes, test-only routes, Pages assets, events and jobs are not counted.

Counts: `core` 23; `families` 26; `pipeline` 4; `teachers` 15; `trials` 10; `subscriptions` 19; `tasks` 0; `reports` 4; `meta` 3; `billing` 11. **Total: 115 routes across 10 modules** (POST 58, GET 44, PATCH 10, DELETE 3). Tasks has no HTTP declaration (`src/modules/tasks/module.ts:13–16,39–49`); do not infer an endpoint from its handlers or hooks.

### Reading the columns

- Permission and guard are the actual declaration, not inferred role names: `PUBLIC` maps to `public`, `PUBLIC_GUARDED` to `public_guarded` (`src/contracts/permissions.ts:71–78`). The latter requires a registered guard; route grants do not replace service-side scope/role, CSRF, ownership or state checks (`src/worker/registry.ts:83–101`, `src/worker/rbac.ts:5–15`, `src/worker/app.ts:83–115`). `core/module.ts:58` registers the two guards. See `CLAUDE.md:428–434` and `TASKS.md:21–22`; this table is not a permission-change proposal.
- Media means **request body media type**, not response type. `RouteDef.bodyMedia` is optional (`src/contracts/module.ts:23–35`). GET: no request body expected; dispatcher skips body validation. For a non-GET with body, explicit media wins; otherwise dispatcher defaults to JSON for protected routes, except Meta CSV import, which uses CSV. A guarded route without an explicit declaration would retain its own format, but all guarded routes in this snapshot explicitly declare JSON. `src/worker/app.ts:117–137` and `src/modules/meta/api.ts:18–20`. JSON import paths use the import parser; billing and manual Meta use their specialized parsers. A media type in the table is not a claim that every write requires a nonempty body.
- Five bodyless-capable core actions are marked optional from their handlers (`src/modules/core/api.ts:23–29,32–38,74–77,87–91,116–119`). Logout specifically has the actual zero-byte stream exception in the dispatcher (`app.ts:123–135`); no other path is assumed to have it. All other declared write paths use a body reader in the registered API/import handlers, including DELETE contact, child and availability-slot operations. `src/shared/body.ts:16–17,36–44,79–87` preserves shared validation; do not infer accepted arbitrary JSON from this inventory.
- Media totals: 44 GET/no expected body; 70 JSON media if body present (including optional actions); 1 CSV. See `test/body-parser.test.ts:26–72`, `test/body-guard-order.test.ts:11–43`, `test/auth-logout-body.test.ts:20–40`. No new media or size rule.

| Module | Method | Full path | Permission | Guard | Request body media | Handler | Declaration |
|---|---|---|---|---|---|---|---|
| core | POST | `/api/imports` | `imports.manage` | — | `application/json` (default) | `createImport` | [module.ts:13](../src/modules/core/module.ts#L13) |
| core | POST | `/api/imports/:importId/rejections` | `imports.manage` | — | `application/json` (default) | `rejectImportRow` | [module.ts:14](../src/modules/core/module.ts#L14) |
| core | POST | `/api/imports/:importId/seal` | `imports.manage` | — | `application/json` (default) | `sealImport` | [module.ts:15](../src/modules/core/module.ts#L15) |
| core | POST | `/api/imports/:importId/complete` | `imports.manage` | — | `application/json` (default) | `completeImport` | [module.ts:16](../src/modules/core/module.ts#L16) |
| core | GET | `/api/imports/:importId/report` | `imports.manage` | — | — (GET) | `importReport` | [module.ts:17](../src/modules/core/module.ts#L17) |
| core | GET | `/api/health` | `public` | — | — (GET) | `health` | [module.ts:18](../src/modules/core/module.ts#L18) |
| core | POST | `/api/system/health-check` | `system.health` | — | `application/json` (default); body optional | `healthCheck` | [module.ts:19](../src/modules/core/module.ts#L19) |
| core | POST | `/api/system/outbox/:id/requeue` | `system.health` | — | `application/json` (default); body optional | `outboxRequeue` | [module.ts:21](../src/modules/core/module.ts#L21) |
| core | GET | `/api/system/outbox/dead` | `system.health` | — | — (GET) | `outboxDead` | [module.ts:23](../src/modules/core/module.ts#L23) |
| core | POST | `/api/auth/login` | `public_guarded` | `login_rate_limit` | `application/json` (explicit) | `authLogin` | [module.ts:26](../src/modules/core/module.ts#L26) |
| core | POST | `/api/auth/2fa/verify` | `public_guarded` | `login_rate_limit` | `application/json` (explicit) | `authVerify2fa` | [module.ts:27](../src/modules/core/module.ts#L27) |
| core | POST | `/api/auth/2fa/enroll` | `public_guarded` | `login_rate_limit` | `application/json` (explicit); body optional | `authEnrollStart` | [module.ts:28](../src/modules/core/module.ts#L28) |
| core | POST | `/api/auth/2fa/enroll/confirm` | `public_guarded` | `login_rate_limit` | `application/json` (explicit) | `authEnrollConfirm` | [module.ts:29](../src/modules/core/module.ts#L29) |
| core | GET | `/api/auth/me` | `account.self` | — | — (GET) | `authMe` | [module.ts:31](../src/modules/core/module.ts#L31) |
| core | POST | `/api/auth/logout` | `public_guarded` | `logout_session` | `application/json` (explicit); body optional (zero-byte exception) | `authLogout` | [module.ts:34](../src/modules/core/module.ts#L34) |
| core | POST | `/api/auth/password` | `account.self` | — | `application/json` (default) | `authChangePassword` | [module.ts:35](../src/modules/core/module.ts#L35) |
| core | GET | `/api/users` | `users.manage` | — | — (GET) | `usersList` | [module.ts:37](../src/modules/core/module.ts#L37) |
| core | POST | `/api/users` | `users.manage` | — | `application/json` (default) | `usersCreate` | [module.ts:38](../src/modules/core/module.ts#L38) |
| core | PATCH | `/api/users/:id` | `users.manage` | — | `application/json` (default) | `usersUpdate` | [module.ts:39](../src/modules/core/module.ts#L39) |
| core | POST | `/api/users/:id/password` | `users.manage` | — | `application/json` (default) | `usersResetPassword` | [module.ts:40](../src/modules/core/module.ts#L40) |
| core | POST | `/api/users/:id/2fa/reset` | `users.manage` | — | `application/json` (default); body optional | `usersReset2fa` | [module.ts:41](../src/modules/core/module.ts#L41) |
| core | GET | `/api/settings/labels/:catalog` | `account.self` | — | — (GET) | `labelsGet` | [module.ts:43](../src/modules/core/module.ts#L43) |
| core | PATCH | `/api/settings/labels/:catalog/:key` | `settings.manage` | — | `application/json` (default) | `labelsSet` | [module.ts:44](../src/modules/core/module.ts#L44) |
| families | POST | `/api/imports/:importId/families` | `imports.manage` | — | `application/json` (default) | `stageFamily` | [module.ts:12](../src/modules/families/module.ts#L12) |
| families | POST | `/api/imports/:importId/children` | `imports.manage` | — | `application/json` (default) | `stageChild` | [module.ts:13](../src/modules/families/module.ts#L13) |
| families | GET | `/api/imports/families/:id` | `imports.manage` | — | — (GET) | `familyImportStatus` | [module.ts:14](../src/modules/families/module.ts#L14) |
| families | GET | `/api/imports/children/:id` | `imports.manage` | — | — (GET) | `childImportStatus` | [module.ts:15](../src/modules/families/module.ts#L15) |
| families | GET | `/api/families` | `families.read` | — | — (GET) | `list` | [module.ts:16](../src/modules/families/module.ts#L16) |
| families | GET | `/api/families/lost` | `families.read` | — | — (GET) | `lost` | [module.ts:17](../src/modules/families/module.ts#L17) |
| families | GET | `/api/families/lookup` | `families.phones.read` | — | — (GET) | `lookup` | [module.ts:18](../src/modules/families/module.ts#L18) |
| families | GET | `/api/families/:id` | `families.read` | — | — (GET) | `get` | [module.ts:19](../src/modules/families/module.ts#L19) |
| families | POST | `/api/families` | `families.write` | — | `application/json` (default) | `create` | [module.ts:20](../src/modules/families/module.ts#L20) |
| families | PATCH | `/api/families/:id` | `families.write` | — | `application/json` (default) | `update` | [module.ts:21](../src/modules/families/module.ts#L21) |
| families | POST | `/api/families/:id/opt-out` | `families.write` | — | `application/json` (default) | `optOut` | [module.ts:22](../src/modules/families/module.ts#L22) |
| families | POST | `/api/families/:id/contacts` | `families.write` | — | `application/json` (default) | `addContact` | [module.ts:23](../src/modules/families/module.ts#L23) |
| families | PATCH | `/api/families/:id/contacts/:contactId` | `families.write` | — | `application/json` (default) | `updateContact` | [module.ts:24](../src/modules/families/module.ts#L24) |
| families | DELETE | `/api/families/:id/contacts/:contactId` | `families.write` | — | `application/json` (default) | `removeContact` | [module.ts:25](../src/modules/families/module.ts#L25) |
| families | POST | `/api/families/:id/children` | `families.write` | — | `application/json` (default) | `addChild` | [module.ts:26](../src/modules/families/module.ts#L26) |
| families | PATCH | `/api/families/:id/children/:childId` | `families.write` | — | `application/json` (default) | `updateChild` | [module.ts:27](../src/modules/families/module.ts#L27) |
| families | DELETE | `/api/families/:id/children/:childId` | `families.write` | — | `application/json` (default) | `removeChild` | [module.ts:28](../src/modules/families/module.ts#L28) |
| families | POST | `/api/families/:id/qualification` | `families.write` | — | `application/json` (default) | `answer` | [module.ts:29](../src/modules/families/module.ts#L29) |
| families | POST | `/api/families/:id/objections` | `families.write` | — | `application/json` (default) | `objection` | [module.ts:30](../src/modules/families/module.ts#L30) |
| families | POST | `/api/referrals` | `families.write` | — | `application/json` (default) | `createReferral` | [module.ts:31](../src/modules/families/module.ts#L31) |
| families | PATCH | `/api/referrals/:id/reward` | `referrals.approveReward` | — | `application/json` (default) | `rewardReferral` | [module.ts:32](../src/modules/families/module.ts#L32) |
| families | GET | `/api/preapproved-messages` | `families.read` | — | — (GET) | `preapprovedList` | [module.ts:33](../src/modules/families/module.ts#L33) |
| families | POST | `/api/preapproved-messages` | `settings.manage` | — | `application/json` (default) | `preapprovedCreate` | [module.ts:34](../src/modules/families/module.ts#L34) |
| families | PATCH | `/api/preapproved-messages/:id` | `settings.manage` | — | `application/json` (default) | `preapprovedUpdate` | [module.ts:35](../src/modules/families/module.ts#L35) |
| families | POST | `/api/families/:id/merge` | `families.merge` | — | `application/json` (default) | `merge` | [module.ts:37](../src/modules/families/module.ts#L37) |
| families | POST | `/api/families/:id/anonymize` | `families.anonymize` | — | `application/json` (default) | `anonymize` | [module.ts:38](../src/modules/families/module.ts#L38) |
| pipeline | GET | `/api/pipeline/board` | `families.read` | — | — (GET) | `board` | [module.ts:12](../src/modules/pipeline/module.ts#L12) |
| pipeline | GET | `/api/pipeline/families/:id/history` | `families.read` | — | — (GET) | `history` | [module.ts:13](../src/modules/pipeline/module.ts#L13) |
| pipeline | POST | `/api/pipeline/families/:id/move` | `families.write` | — | `application/json` (default) | `move` | [module.ts:14](../src/modules/pipeline/module.ts#L14) |
| pipeline | GET | `/api/pipeline/cache-check` | `system.health` | — | — (GET) | `cacheCheck` | [module.ts:16](../src/modules/pipeline/module.ts#L16) |
| teachers | POST | `/api/imports/:importId/teachers` | `imports.manage` | — | `application/json` (default) | `stageTeacher` | [module.ts:12](../src/modules/teachers/module.ts#L12) |
| teachers | GET | `/api/imports/teachers/:id` | `imports.manage` | — | — (GET) | `teacherImportStatus` | [module.ts:13](../src/modules/teachers/module.ts#L13) |
| teachers | GET | `/api/teachers` | `teachers.read` | — | — (GET) | `list` | [module.ts:15](../src/modules/teachers/module.ts#L15) |
| teachers | GET | `/api/teachers/me` | `teachers.read` | — | — (GET) | `mine` | [module.ts:16](../src/modules/teachers/module.ts#L16) |
| teachers | GET | `/api/teachers/:id` | `teachers.read` | — | — (GET) | `get` | [module.ts:17](../src/modules/teachers/module.ts#L17) |
| teachers | POST | `/api/teachers` | `teachers.write` | — | `application/json` (default) | `create` | [module.ts:18](../src/modules/teachers/module.ts#L18) |
| teachers | PATCH | `/api/teachers/:id` | `teachers.write` | — | `application/json` (default) | `update` | [module.ts:19](../src/modules/teachers/module.ts#L19) |
| teachers | POST | `/api/teachers/:id/suspend` | `teachers.write` | — | `application/json` (default) | `suspend` | [module.ts:21](../src/modules/teachers/module.ts#L21) |
| teachers | GET | `/api/teachers/:id/availability` | `teachers.read` | — | — (GET) | `occurrences` | [module.ts:24](../src/modules/teachers/module.ts#L24) |
| teachers | POST | `/api/teachers/:id/availability` | `teachers.availability.write` | — | `application/json` (default) | `addSlot` | [module.ts:25](../src/modules/teachers/module.ts#L25) |
| teachers | PATCH | `/api/teachers/:id/availability/:slotId` | `teachers.availability.write` | — | `application/json` (default) | `updateSlot` | [module.ts:26](../src/modules/teachers/module.ts#L26) |
| teachers | DELETE | `/api/teachers/:id/availability/:slotId` | `teachers.availability.write` | — | `application/json` (default) | `removeSlot` | [module.ts:27](../src/modules/teachers/module.ts#L27) |
| teachers | GET | `/api/teachers/:id/hours` | `teachers.hours.read` | — | — (GET) | `hours` | [module.ts:30](../src/modules/teachers/module.ts#L30) |
| teachers | GET | `/api/teachers/:id/rates` | `payroll.read` | — | — (GET) | `rates` | [module.ts:31](../src/modules/teachers/module.ts#L31) |
| teachers | POST | `/api/teachers/:id/rates` | `payroll.manage` | — | `application/json` (default) | `addRate` | [module.ts:32](../src/modules/teachers/module.ts#L32) |
| trials | GET | `/api/trials` | `trials.read` | — | — (GET) | `list` | [module.ts:14](../src/modules/trials/module.ts#L14) |
| trials | GET | `/api/trials/slots` | `trials.read` | — | — (GET) | `slots` | [module.ts:16](../src/modules/trials/module.ts#L16) |
| trials | GET | `/api/trials/:id` | `trials.read` | — | — (GET) | `get` | [module.ts:17](../src/modules/trials/module.ts#L17) |
| trials | POST | `/api/trials` | `trials.write` | — | `application/json` (default) | `book` | [module.ts:18](../src/modules/trials/module.ts#L18) |
| trials | POST | `/api/trials/:id/rebook` | `trials.write` | — | `application/json` (default) | `rebook` | [module.ts:19](../src/modules/trials/module.ts#L19) |
| trials | POST | `/api/trials/:id/attendance` | `trials.write` | — | `application/json` (default) | `attendance` | [module.ts:20](../src/modules/trials/module.ts#L20) |
| trials | POST | `/api/trials/:id/group` | `trials.write` | — | `application/json` (default) | `group` | [module.ts:21](../src/modules/trials/module.ts#L21) |
| trials | POST | `/api/trials/:id/cancel` | `trials.write` | — | `application/json` (default) | `cancel` | [module.ts:22](../src/modules/trials/module.ts#L22) |
| trials | POST | `/api/trials/:id/offer` | `trials.write` | — | `application/json` (default) | `offer` | [module.ts:23](../src/modules/trials/module.ts#L23) |
| trials | POST | `/api/trials/:id/report` | `trials.report` | — | `application/json` (default) | `report` | [module.ts:24](../src/modules/trials/module.ts#L24) |
| subscriptions | POST | `/api/imports/:importId/subscriptions` | `imports.manage` | — | `application/json` (default) | `stageSubscription` | [module.ts:18](../src/modules/subscriptions/module.ts#L18) |
| subscriptions | GET | `/api/imports/subscriptions/:id` | `imports.manage` | — | — (GET) | `subscriptionImportStatus` | [module.ts:19](../src/modules/subscriptions/module.ts#L19) |
| subscriptions | GET | `/api/subscriptions/packages` | `subscriptions.read` | — | — (GET) | `packages` | [module.ts:20](../src/modules/subscriptions/module.ts#L20) |
| subscriptions | GET | `/api/subscriptions/hours` | `subscriptions.aggregate` | — | — (GET) | `hours` | [module.ts:22](../src/modules/subscriptions/module.ts#L22) |
| subscriptions | GET | `/api/subscriptions/capacity` | `subscriptions.read` | — | — (GET) | `capacity` | [module.ts:24](../src/modules/subscriptions/module.ts#L24) |
| subscriptions | GET | `/api/subscriptions` | `subscriptions.read` | — | — (GET) | `list` | [module.ts:25](../src/modules/subscriptions/module.ts#L25) |
| subscriptions | GET | `/api/subscriptions/:id` | `subscriptions.read` | — | — (GET) | `get` | [module.ts:26](../src/modules/subscriptions/module.ts#L26) |
| subscriptions | POST | `/api/subscriptions` | `subscriptions.write` | — | `application/json` (default) | `create` | [module.ts:27](../src/modules/subscriptions/module.ts#L27) |
| subscriptions | POST | `/api/subscriptions/:id/change` | `subscriptions.write` | — | `application/json` (default) | `change` | [module.ts:28](../src/modules/subscriptions/module.ts#L28) |
| subscriptions | POST | `/api/subscriptions/:id/pause` | `subscriptions.write` | — | `application/json` (default) | `pause` | [module.ts:29](../src/modules/subscriptions/module.ts#L29) |
| subscriptions | POST | `/api/subscriptions/:id/resume` | `subscriptions.write` | — | `application/json` (default) | `resume` | [module.ts:30](../src/modules/subscriptions/module.ts#L30) |
| subscriptions | POST | `/api/subscriptions/:id/stop` | `subscriptions.write` | — | `application/json` (default) | `stop` | [module.ts:31](../src/modules/subscriptions/module.ts#L31) |
| subscriptions | GET | `/api/lessons` | `subscriptions.read` | — | — (GET) | `lessons` | [module.ts:32](../src/modules/subscriptions/module.ts#L32) |
| subscriptions | POST | `/api/lessons/:id/attendance` | `subscriptions.attendance` | — | `application/json` (default) | `attendance` | [module.ts:33](../src/modules/subscriptions/module.ts#L33) |
| subscriptions | POST | `/api/lessons/:id/substitute` | `subscriptions.write` | — | `application/json` (default) | `substitute` | [module.ts:34](../src/modules/subscriptions/module.ts#L34) |
| subscriptions | POST | `/api/lessons/:id/cancel` | `subscriptions.write` | — | `application/json` (default) | `cancelLesson` | [module.ts:35](../src/modules/subscriptions/module.ts#L35) |
| subscriptions | POST | `/api/lessons/:id/reschedule` | `subscriptions.write` | — | `application/json` (default) | `reschedule` | [module.ts:36](../src/modules/subscriptions/module.ts#L36) |
| subscriptions | GET | `/api/lesson-conflicts` | `subscriptions.read` | — | — (GET) | `conflicts` | [module.ts:38](../src/modules/subscriptions/module.ts#L38) |
| subscriptions | POST | `/api/lesson-conflicts/:id/resolve` | `subscriptions.write` | — | `application/json` (default) | `resolveConflict` | [module.ts:39](../src/modules/subscriptions/module.ts#L39) |
| reports | GET | `/api/reports/funnel` | `reports.read` | — | — (GET) | `funnel` | [module.ts:8](../src/modules/reports/module.ts#L8) |
| reports | GET | `/api/reports/acquisition` | `reports.read` | — | — (GET) | `acquisition` | [module.ts:9](../src/modules/reports/module.ts#L9) |
| reports | GET | `/api/reports/hours` | `reports.read` | — | — (GET) | `hours` | [module.ts:10](../src/modules/reports/module.ts#L10) |
| reports | GET | `/api/reports/stop-reasons` | `reports.read` | — | — (GET) | `stopReasons` | [module.ts:11](../src/modules/reports/module.ts#L11) |
| meta | GET | `/api/meta/spend` | `adSpend.read` | — | — (GET) | `list` | [module.ts:7](../src/modules/meta/module.ts#L7) |
| meta | POST | `/api/meta/spend` | `adSpend.manage` | — | `application/json` (default) | `manual` | [module.ts:8](../src/modules/meta/module.ts#L8) |
| meta | POST | `/api/meta/spend/import` | `adSpend.manage` | — | `text/csv` (default) | `importCsv` | [module.ts:9](../src/modules/meta/module.ts#L9) |
| billing | POST | `/api/billing/payments` | `billing.recordPayment` | — | `application/json` (default) | `record` | [module.ts:9](../src/modules/billing/module.ts#L9) |
| billing | GET | `/api/billing/invoices` | `billing.read` | — | — (GET) | `invoices` | [module.ts:10](../src/modules/billing/module.ts#L10) |
| billing | GET | `/api/billing/payments` | `billing.read` | — | — (GET) | `payments` | [module.ts:11](../src/modules/billing/module.ts#L11) |
| billing | POST | `/api/billing/payment-requests` | `billing.recordPayment` | — | `application/json` (default) | `createRequest` | [module.ts:12](../src/modules/billing/module.ts#L12) |
| billing | POST | `/api/billing/payment-requests/:id/confirm` | `billing.recordPayment` | — | `application/json` (default) | `confirmRequest` | [module.ts:13](../src/modules/billing/module.ts#L13) |
| billing | POST | `/api/billing/payment-requests/:id/reject` | `billing.recordPayment` | — | `application/json` (default) | `rejectRequest` | [module.ts:14](../src/modules/billing/module.ts#L14) |
| billing | GET | `/api/billing/payment-requests` | `billing.read` | — | — (GET) | `listRequests` | [module.ts:15](../src/modules/billing/module.ts#L15) |
| billing | GET | `/api/billing/payment-requests/mine` | `billing.recordPayment` | — | — (GET) | `listMyRequests` | [module.ts:16](../src/modules/billing/module.ts#L16) |
| billing | GET | `/api/billing/rejection-reasons` | `settings.manage` | — | — (GET) | `listRejectionReasons` | [module.ts:17](../src/modules/billing/module.ts#L17) |
| billing | POST | `/api/billing/rejection-reasons` | `settings.manage` | — | `application/json` (default) | `createRejectionReason` | [module.ts:18](../src/modules/billing/module.ts#L18) |
| billing | PATCH | `/api/billing/rejection-reasons/:code` | `settings.manage` | — | `application/json` (default) | `patchRejectionReason` | [module.ts:19](../src/modules/billing/module.ts#L19) |

## 2. Financial domain operations without a direct HTTP route

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

The four confirmations requested here are already inventoried in `docs/SYSTEM_GAPS_RANKED.md:29–38` and integration work is documented in `docs/INTEGRATION-HANDOFF.md:282–288`. Rechecked the actual definitions at this SHA and the complete route table above. `src/modules/billing/module.ts:8–20` and `src/modules/billing/api.ts:9–34` expose payment recording, payment-request creation/decision, read lists and rejection-reason management, not these document operations. The existing payment-request confirmation is not any of the four confirmations below. Legacy Meta spend ingest is separate from accounting ad-spend commands. Table includes exported financial write/document lifecycle commands, plus related configuration/period controls, not every low-level Tx helper or event callback. "No route" means **no dedicated registered HTTP entry for the operation** at this SHA, not that a helper is unreachable indirectly from an existing handler or that a service can be called without its authorization checks. Functions listed as internal primitives are not recommendations to expose them.

| Domain | Function | Source definition (src/modules/billing/) | Existing operation | Direct registered HTTP route |
|---|---|---|---|---|
| Expense | `confirmExpense` | [expense-ledger.ts:35](../src/modules/billing/expense-ledger.ts#L35) | Confirm expense / recognize payable | None |
| Payroll | `confirmPayroll` | [payroll-ledger.ts:27](../src/modules/billing/payroll-ledger.ts#L27) | Confirm payroll document / recognize payable (not a separate payroll-run entity) | None |
| Credit note | `confirmCreditNote` | [credit-notes.ts:60](../src/modules/billing/credit-notes.ts#L60) | Confirm credit note | None |
| Invoice draft | `confirmInvoiceDraft` | [invoice-lifecycle.ts:13](../src/modules/billing/invoice-lifecycle.ts#L13) | Confirm draft and issue invoice | None |
| Expense | `createExpense` | [expenses.ts:42](../src/modules/billing/expenses.ts#L42) | Create draft | None |
| Expense | `reviseExpense` | [expenses.ts:51](../src/modules/billing/expenses.ts#L51) | Revise draft | None |
| Expense | `cancelExpense` | [expenses.ts:58](../src/modules/billing/expenses.ts#L58) | Cancel draft | None |
| Expense | `recordExpensePayment` | [expense-ledger.ts:58](../src/modules/billing/expense-ledger.ts#L58) | Record settlement | None |
| Expense | `voidExpense` | [expense-ledger.ts:74](../src/modules/billing/expense-ledger.ts#L74) | Void confirmed expense | None |
| Payroll | `createPayroll` | [payroll.ts:39](../src/modules/billing/payroll.ts#L39) | Create draft | None |
| Payroll | `revisePayroll` | [payroll.ts:48](../src/modules/billing/payroll.ts#L48) | Revise draft | None |
| Payroll | `cancelPayroll` | [payroll.ts:54](../src/modules/billing/payroll.ts#L54) | Cancel draft | None |
| Payroll | `recordPayrollPayment` | [payroll-ledger.ts:60](../src/modules/billing/payroll-ledger.ts#L60) | Record settlement | None |
| Payroll | `voidPayroll` | [payroll-ledger.ts:76](../src/modules/billing/payroll-ledger.ts#L76) | Void confirmed payroll | None |
| Credit note | `createCreditNote` | [credit-notes.ts:39](../src/modules/billing/credit-notes.ts#L39) | Create draft | None |
| Credit note | `cancelCreditNote` | [credit-notes.ts:52](../src/modules/billing/credit-notes.ts#L52) | Cancel draft | None |
| Credit application | `applyCredit` | [credit-applications.ts:20](../src/modules/billing/credit-applications.ts#L20) | Apply credit to invoice | None |
| Invoice draft | `createInvoiceDraft` | [invoice-drafts.ts:84](../src/modules/billing/invoice-drafts.ts#L84) | Create draft | None |
| Invoice draft | `reviseInvoiceDraft` | [invoice-drafts.ts:88](../src/modules/billing/invoice-drafts.ts#L88) | Revise draft | None |
| Invoice draft | `cancelInvoiceDraft` | [invoice-drafts.ts:96](../src/modules/billing/invoice-drafts.ts#L96) | Cancel draft | None |
| Invoice issuance | `issueInvoice` | [invoice-issuance.ts:54](../src/modules/billing/invoice-issuance.ts#L54) | Direct invoice issuance | None |
| Invoice correction | `voidConfirmedInvoice` | [invoice-lifecycle.ts:54](../src/modules/billing/invoice-lifecycle.ts#L54) | Void confirmed invoice | None |
| Invoice correction | `returnInvoiceToDraft` | [invoice-lifecycle.ts:55](../src/modules/billing/invoice-lifecycle.ts#L55) | Return to replacement draft | None |
| Invoice correction | `reissueInvoice` | [invoice-lifecycle.ts:56](../src/modules/billing/invoice-lifecycle.ts#L56) | Alias of returnInvoiceToDraft; not separate issuance | None |
| Refund | `createRefundApproval` | [refunds.ts:91](../src/modules/billing/refunds.ts#L91) | Record approval | None |
| Refund | `recordRefund` | [refunds.ts:112](../src/modules/billing/refunds.ts#L112) | Record refund | None |
| Payment correction | `reversePayment` | [payment-reversals.ts:33](../src/modules/billing/payment-reversals.ts#L33) | Reverse payment | None |
| Accounting ad spend | `ingestAdSpend` | [ad-spend.ts:59](../src/modules/billing/ad-spend.ts#L59) | Record observations and deltas | None |
| Accounting ad spend | `enterManualAdSpend` | [ad-spend.ts:90](../src/modules/billing/ad-spend.ts#L90) | Record manual entry | None |
| Accounting ad spend | `backfillAdSpend` | [ad-spend-ledger.ts:49](../src/modules/billing/ad-spend-ledger.ts#L49) | Backfill posting | None |
| Accounting ad spend | `postDeferredAdSpend` | [ad-spend-ledger.ts:50](../src/modules/billing/ad-spend-ledger.ts#L50) | Explicit deferred posting | None |
| Ledger | `backfillLedgerSource` | [ledger-reconciliation.ts:38](../src/modules/billing/ledger-reconciliation.ts#L38) | Backfill authoritative source | None |
| Ledger (internal primitive) | `postJournal` | [ledger-posting.ts:55](../src/modules/billing/ledger-posting.ts#L55) | Post journal; not a proposed general HTTP endpoint | None |
| Ledger (internal primitive) | `reverseJournal` | [ledger-posting.ts:69](../src/modules/billing/ledger-posting.ts#L69) | Reverse journal; not a proposed general HTTP endpoint | None |
| Finance configuration | `createAdSpendAccount` | [ad-spend.ts:34](../src/modules/billing/ad-spend.ts#L34) | Configure accounting ad account | None |
| Finance configuration | `configureAdSpendAccount` | [ad-spend.ts:39](../src/modules/billing/ad-spend.ts#L39) | Version account configuration | None |
| Finance configuration | `createLedgerAccount` | [ledger-catalog.ts:19](../src/modules/billing/ledger-catalog.ts#L19) | Create ledger account | None |
| Finance configuration | `updateLedgerAccount` | [ledger-catalog.ts:25](../src/modules/billing/ledger-catalog.ts#L25) | Update account | None |
| Finance configuration | `createFinancialCategory` | [ledger-catalog.ts:41](../src/modules/billing/ledger-catalog.ts#L41) | Create category | None |
| Finance configuration | `reviseFinancialCategory` | [ledger-catalog.ts:47](../src/modules/billing/ledger-catalog.ts#L47) | Version category | None |
| Finance configuration | `registerFinancialSource` | [ledger-catalog.ts:59](../src/modules/billing/ledger-catalog.ts#L59) | Register source (inactive) | None |
| Finance configuration | `setFinancialSourceActive` | [ledger-catalog.ts:65](../src/modules/billing/ledger-catalog.ts#L65) | Change source activation | None |
| Finance control | `changePeriodLock` | [ledger-periods.ts:23](../src/modules/billing/ledger-periods.ts#L23) | Explicit period close/reopen | None |

The listed `reissueInvoice` is an alias, not an independent operation. The table is 43 named exports including that alias and related financial configuration/control commands; no attempt to count every write performed by a Tx. `stageJournal`, `stageLegacy`, `stageNewInvoiceLedger`, `stageNewPaymentLedger`, `stageNewRefundLedger` and other staging helpers are internal building blocks, not additional document-confirmation endpoints (`ledger-posting.ts:53`, `ledger-legacy.ts:39,94,116,136`). The existing payment route uses the payment planning/ledger staging path (`service.ts:58,82`); event handlers can also post eligible source facts (`ledger-legacy.ts:66–77`, `billing/module.ts:23`). Do not interpret absence of a direct endpoint as absence of all ledger activity. Existing human ledger authorization and distinct-confirmer constraints remain (`ledger-common.ts:19–36`); source activation and owner/accountant review stay separate gates (`docs/OWNER-DECISIONS.md:425–431,604–614`, `docs/INTEGRATION-HANDOFF.md:291`). No general journal posting route, new handler, or change to an earlier decision is introduced.

## 3. Written acceptance checks (not run)

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

- On the exact SHA, compare each module's literal method/path/permission/guard/bodyMedia with the table and assert the per-module counts and unique method/path count. Reuse `buildRuntime` and its route registration checks; include tasks' empty array and all ten registered modules.
- Reuse `test/rbac.test.ts`, `test/public-guarded.test.ts`, `test/body-parser.test.ts`, `test/body-guard-order.test.ts` and `test/auth-logout-body.test.ts`; verify declared permission/guard, JSON versus CSV media handling, bodyless actions, and existing authorization/scope rules with fictional data. Preserve guard order and existing tests.
- Cross-check the financial command names against the module/API declarations, distinguish direct payment/request confirmation and legacy Meta spend from latent domain commands; reuse existing `test/billing-expenses.test.ts`, `test/billing-payroll.test.ts`, `test/billing-credit-notes.test.ts`, `test/billing-invoice-lifecycle.test.ts` for service-level coverage, not evidence of an HTTP route. No invented endpoints or authorization shortcuts.
- Scope: source inspection and generated declaration table only. No executable test files added or altered (docs-only); tests/typecheck/runtime registration/HTTP probes: **not run**. No full dynamic call graph or actual D1/browser/production verification. The four confirmations and other direct-entry omissions are determined from the current route registry and handlers, not a guarantee of feature readiness.

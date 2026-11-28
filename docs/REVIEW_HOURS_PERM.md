# Defensive static review — teacher hours permission

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Baseline: `pilot/impl-int-18-1`, `af233b8de796563923a0dcc932ea8c01c846ae96`. Scope: GET /api/teachers/:id/hours, its grant, ownership query and response privacy; adjacent interfaces considered only to delimit the guarantee. Static review with fictional test specifications; no production data, HTTP probing or code changes. HOLD = existing safeguard holds on inspected source under stated assumptions; LIMITATION = boundary or missing evidence; BLOCKER = demonstrated source inconsistency preventing certification of a specified guarantee. Not an independent human review; no owner approval. No earlier decision changed.

## Existing rules and references

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Read CLAUDE.md §11 (:407–431,434–440), TASKS.md:80–93,121–139, docs/OWNER-DECISIONS.md:713–723 (P05) and :1282–1292 (N09), docs/DECISIONS.md:120, docs/ROUTE_INVENTORY.md:89–90. Existing teacher profile and availability access is separate from payroll, and actual held lessons are distinct from reserved hours. P05 is still unconfirmed and says accounting payroll remains owner/admin only, teacher own payslip is not implemented; it does not specifically approve coordinator access to individual historical operational hours. N09 governs AI projections, not human operational access. The current code explicitly introduces operational hours separately from rates (`src/modules/teachers/service.ts:442–456`). Preserve that separation; do not reinterpret the new grant as an owner-approved expansion of payroll or AI permissions.

## H1 — HOLD: exact route and role matrix

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/contracts/permissions.ts:15–20` declares teachers.hours.read separately from teachers.read and payroll.read (:45–46). `src/modules/teachers/module.ts:29–32` registers a protected GET hours route; `src/worker/app.ts:77–98,111–113` resolves the principal, authorizes the route and supplies a read-only Tx. `src/modules/teachers/api.ts:11–15,29` passes the server-derived authorization, path ID and query to getHours. No client-supplied role/scope is used.

| Principal | Grant / scope | Expected HTTP result for valid month | Source |
|---|---|---|---|
| owner | all | 200 for any nondeleted teacher profile | permissions.ts:95,98–99 |
| admin | all | 200 for any nondeleted teacher profile | permissions.ts:100–105 |
| coordinator | all | 200 for any nondeleted teacher profile | permissions.ts:140–155, specifically :146 |
| teacher | own | 200 for profile currently linked to that authenticated user; other/missing profile 404 | permissions.ts:157–170, specifically :162; subscriptions/queries.ts:339–344 |
| sales | none | 403 | permissions.ts:119–139 |
| marketing | none | 403 | permissions.ts:106–118 |
| anonymous/invalid authentication | none | 401 | worker/rbac.ts:6–8; core/auth.ts:72–104 |
| valid service token, no matching permission | none | 403 | worker/rbac.ts:14–15 |
| valid service token with teachers.hours.read | middleware all, service explicitly denies | 403 | worker/rbac.ts:14–15; teachers/service.ts:444–445 |

File references in matrix are under src/contracts for permissions.ts, src/worker for worker/*, src/modules for other module references. Expected status assumes valid route, supported input and functioning DB; validation failures can precede teacher lookup. `test/teacher-hours.test.ts:40–61` directly asserts the six roles, foreign/missing 404, anonymous 401 and scoped service 403; `test/rbac.test.ts:47–80` covers underlying role matrix invariants. No new role grants proposed.

## H2 — HOLD: ownership enforced in the aggregate statement

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/modules/subscriptions/queries.ts:329–344` uses the existing `teacherScopeWhere(auth,'t.user_id')` helper (`src/modules/teachers/queries.ts:43–47`). The aggregate SELECT is correlated to the teacher row, whose ID, nondeleted status and own-scope user_id constraint are checked in that same SQL statement. Parameters are bound, not interpolated from request values; only the fixed helper generates the scope SQL. Unsupported scopes yield no rows. A teacher cannot obtain another currently unlinked teacher's total through this direct endpoint under the server-derived teacher-own authorization. No separate precheck followed by an unscoped aggregate. No teacher row yields the same 404 message for missing/out-of-scope (`teachers/service.ts:449–451`), while an authorized existing profile without evidence yields a row with null. `test/teacher-hours.test.ts:49–59` asserts these distinctions. Preserve the single-query scope and use of user_id rather than confusing account ID with teacher profile ID.

## H3 — HOLD: human-only endpoint and authentication boundary

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Generic RBAC grants service principals all scope when their token contains the permission (`src/worker/rbac.ts:14–15`); getHours explicitly rejects non-user principals before month validation or DB aggregate (`src/modules/teachers/service.ts:444–449`). Real principal resolution is server-side: active/nondeleted hashed token with known permissions, or valid full user session, version and teacher eligibility, required MFA for owner/admin (`src/modules/core/auth.ts:72–104`). Authorization-header precedence is preserved. The direct endpoint does not treat a service token as a teacher account or rely on UI hiding. Existing scoped-token negative assertion: `test/teacher-hours.test.ts:56`. Keep this service-side human-only condition; do not expand token permissions or change generic RBAC.

## H4 — HOLD: limited projection and correct meaning of hours

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

`src/modules/teachers/service.ts:446–451` permits exactly one optional month, defaults to Cairo current month, validates YYYY-MM within 1001-01..9998-12 and returns exactly teacher_id, month, taught_minutes. `src/shared/time.ts:4–14` supplies Cairo default; `subscriptions/queries.ts:329–344` computes half-open Cairo month bounds in UTC and sums nondeleted held lessons by actual lesson teacher_id, not assigned subscription teacher. No attendance timestamps proving actual elapsed teaching time: this is recorded held lesson duration, not verified clocked time, capacity, compensation, wages, invoice value or payroll calculation. Empty evidence is null, not zero. No note, family/child identifier, individual lesson, rate, currency, pay or contact field in the response. Existing `test/teacher-hours.test.ts:15–37,40–60,64–71` includes substitute attribution, Cairo boundary, excluded statuses/deleted lessons, exact object equality, null and month validation. No rate access widening: rates use payroll.read (`teachers/module.ts:31`, `teachers/service.ts:454–456`); coordinator denied by test :70. Money logic: reviewed by ChatGPT only, not an independent human review.

## H5 — LIMITATION: individual operational hours are not anonymous

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Owner/admin/coordinator all-scope covers inactive but nondeleted profiles too, including unlinked profiles; scope query does not filter t.active (`subscriptions/queries.ts:339–344`). This supports historical operational records, consistent with teacher retention direction in TASKS.md:88, but the returned teacher_id plus exact monthly total is staff performance information. There is no small-sample suppression, approved historical access window or per-team coordinator restriction in this endpoint. This is the implemented all scope, not an observed cross-scope leak. P05 (OWNER-DECISIONS.md:713–723) does not decide this specific operational access policy. Recommend explicit confirmation of coordinator need, inactive-profile/history access and permitted purposes before production use. Do not silently apply marketing/AI aggregate policies to this human route or replace null with zero.

## H6 — LIMITATION: current linkage versus historical account identity

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Own is evaluated against current teachers.user_id, not historical account ownership per month (`teachers/queries.ts:43–47`, `subscriptions/queries.ts:339–344`). Admin/owner control profile linking and updates (`teachers/module.ts:19`, `permissions.ts:95–105,157–171`, `teachers/service.ts:128–166`); link validation requires an active teacher-role user (`teachers/create-ops.ts:54–58`) and nondeleted profile linkage is unique (`migrations/0013_teachers.sql:21–23`). The implementation treats the profile as the durable subject; after legitimate relinking, current profile ownership governs its retained history. Not evidence of unauthorized teacher reassignment. A policy requiring account-at-time-of-lesson privacy is not implemented by this query. Reuse `test/teachers.test.ts:262–272,430–457` for lifecycle coverage, and verify new linkage cases specifically for hours. Confirm whether profiles always represent one human and account reassignment is limited to that same person; avoid repurposing historical identities without explicit policy. Auth resolution and the aggregate are separate statements, so no stronger instantaneous revocation guarantee is asserted for a request already in progress. Existing real-session eligibility tests are general (`test/teacher-suspend-auth.test.ts:14–29,77–104`), not direct hours coverage.

## H7 — LIMITATION: route denial is not a system-wide confidentiality policy

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

The direct endpoint is correctly restricted, but lesson-level data has its own existing operational grants and projection (`src/contracts/permissions.ts:129,150,166`; `src/modules/subscriptions/module.ts:32`; `subscriptions/queries.ts:127–137`; `subscriptions/service.ts:138–150,205–221`). Those legitimate interfaces serve different workflows, including lesson timing, attendance and teacher attribution; a denial of the new aggregate route does not establish that all underlying operational facts are confidential from the holders of separate permissions. Likewise the academy-wide hours report has a different reports.read all-scope gate and projection (`reports/service.ts:19–22,62–83`). No direct hours-scope bypass or unauthorized disclosure was established; do not claim global isolation from this single route. Review cross-interface minimum necessary disclosure and the policy for service integrations holistically, including existing lesson note privacy, without broadening or removing unrelated grants in this task. AI aggregate-only ceiling remains separate (`assistant/field-policy.ts:9–16`, OWNER-DECISIONS.md:1284–1290). No access-evasion procedure provided.

## H8 — LIMITATION: runtime evidence, caching and read audit

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

API responses have no-store set by middleware (`src/worker/app.ts:67–75`); `test/security-headers.test.ts:6–36` covers general API behavior. No evidence of a direct public cache leak from this route. The successful hours GET performs no business writes; read audit count is explicitly unchanged in `test/teacher-hours.test.ts:42–43,60`. CLAUDE.md:444 requires audit of exports, not all individual reads. If staff-performance access logging is needed, it requires a reviewed retention/purpose decision, not logging raw personal data or adding write-on-GET here. Existing hours tests use the fake resolver (`test/support/harness.ts:15–22`, `test/support/families-harness.ts:76–79`) with real route/service queries, not production cookie/token authentication. No runtime test, browser/cache test, real D1 or query plan executed. The index for teacher/date exists (`migrations/0016_subscriptions.sql:112`); no measured performance guarantee.

## Written acceptance cases — not run

**proposed by engineer, ChatGPT and Gemini; owners have NOT seen it**

Reuse existing `test/teacher-hours.test.ts`, RBAC and real auth harness, without rewriting any tests. These are written test specifications for follow-up, not executable changes in this docs-only commit.

| Case | Expected evidence |
|---|---|
| Role and scope matrix | Assert all six grants and direct route statuses, valid and missing teacher, equal foreign/missing 404, teacher without profile; no client query changes scope. |
| Real authentication | Reuse real auth harness for owner/admin MFA, teacher/coordinator sessions and scoped/unscoped test tokens. Verify expired/revoked/ineligible users, real token rejection and unchanged separate rate permissions. |
| Identity lifecycle | Two fictional profiles and accounts; verify ownership follows current permitted linkage after unlink/relink, deleted profile 404 and authorized inactive history; clarify historical ownership policy before stronger assertions. |
| Exact response | Cairo DST/month boundaries, actual substitute attribution, excluded nonheld/deleted lessons, null for no evidence, valid single month only, integer minutes; assert exact three keys and no money/notes/PII other than teacher reference. |
| Read and privacy boundary | Verify no-store and unchanged audit count; review neighboring data interfaces against separately approved operational/privacy requirements, not against a fictitious global hours-only permission. |

Disposition: 4 HOLD, 4 LIMITATION, 0 confirmed BLOCKER for the direct endpoint on this static snapshot. No certification of system-wide confidentiality or actual deployment. Owner policy on all-scope operational history, current linkage and privacy remains unconfirmed. Tests/typecheck/runtime/D1: **not run**. No executable test files, code, migration, workflow or prior decision modified.

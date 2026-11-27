# Simulation — F1 harness (draft, unapproved)
Base: pilot/backend-config-1 @ 109ef32824321c3cee243db9acf149300dfa782c.
Status: implementation only; no simulation result claimed. Typecheck / Full Suite / Mutations: NOT RUN. Simulation: NOT RUN. Money logic: reviewed by ChatGPT only, not an independent human/Opus review.

## Run
`npm run test:sim` — separate Vitest/workerd config, local D1, real migrations from migrations/, existing read-only migration setup. No remote D1, no deploy, no external sending, no billing/settings changes, no real data. Normal test discovery excludes *.sim.ts. No production fixes. F1 remains a separate smoke test.
One test uses fresh isolated storage and creates all business records via actual HTTP route handlers (real authorization, Tx, outbox and registered modules). Requests are sequential and wait for the execution context. The smoke advances the clock by one hour, books one trial and submits an overlapping trial for another child; no notifications are delivered or drained.

## Seed and boundaries
- Fixed initial clock 2026-01-15T12:00:00.000Z; seed 20261126. Seeded LCG + shuffle selects exact cohorts and child attributes. Application clock option covers Tx/outbox but handlers use new Date(); test-only Vitest Date virtualization covers both. D1 SQL engine wall time, migration timestamps, crypto randomness, ULIDs and password salts are not deterministic; compare semantic counts/relationships, not raw IDs or DB bytes. Runtime clock support must be verified in the first run.
- 100 families (70 America/New_York, 30 Africa/Cairo), 150 child profiles (50 sibling families), 20 teacher profiles/accounts, 4 sales, 2 coordinators, 1 owner, 1 admin, 1 marketing (29 users); 5 weekly availability windows per teacher. All telephone inputs are fictional NANP 212-555-0100..0199 and emails use example.test. Cairo is an explicit timezone cohort, not a claim of Egyptian telephone numbers or residence. All prices and business settings remain untouched.
- API paths exist for users, teachers, availability, families, children and trials. The initial owner has no unauthenticated creation route, so exactly one bootstrap user is inserted in the isolated database with a non-login dummy hash. Subsequent users use the actual owner-only API and ephemeral random passwords. A test-only principal resolver reads the role/active status from real users; no login, cookie or 2FA verification is claimed. No mocked business logic. The 150 profiles are children, not 150 active subscriptions (CLAUDE.md definition of student); subscription lifecycle population is not started in F1. This is a baseline cohort choice, not an owner policy decision.
- No staging price seed is needed for the trial-only scenario. No confirmed prices, fee rules or open policy answers are invented. Q1–Q37 remain unconfirmed owner decisions.

## Acceptance and findings
| ID | Assertion / evidence on failure |
|---|---|
| SIM-F-001 | Exact census, staff roles and timezone counts; actual counts in report. |
| SIM-F-002 | Linked child/teacher/family records, valid assignees, unique phones and seed timestamps; actual violation counts. |
| SIM-F-003 | Successful trial, conflicting overlap rejected (409/conflict), one booked trial, simulated timestamp, stage history/cache agree, zero unfinished events; actual response and DB evidence. |
| SIM-F-004 | Unexpected harness, seed or scenario exception; phase and error text. |

The runner prints a JSON report with observed metrics and findings, then fails if any finding exists. IDs identify reproducible checks, not confirmed defects until a run supplies evidence. No source fix is made. F1 reviewer reported typecheck 0 errors, identical simulation metrics on two runs, and unchanged 1301 normal tests. Local runtime behavior is not a staging CPU or quota measurement.

## F2 — normal workflow and inexpensive edge cases (draft)
Base: pilot/simulation-f @ 2599b52. ChatGPT Typecheck / Full Suite / Mutations / Simulation: NOT RUN. F1 verification above is reviewer-reported, not a claim about F2. Separate fresh test file; no change to F1 or test config. F2 allows up to 600 seconds for local execution (not Workers CPU measurement).
All 100 families answer seven qualification questions, move to qualified, book trials and record group membership locally. One family has a no-show (stays trial_booked); 99 attend, receive a teacher report and recorded offer, move manually to offer_sent, and enroll via the real subscriptions API. One enrollment is then stopped before its start date. No payment or actual message is sent. The cohort deliberately exercises a small number of deterministic edges, not actual academy conversion rates.
- Offer endpoint records a timestamp/event and closes its task; it does not move the pipeline. Real manual pipeline move used; no stage fixture.
- No price-write route exists in billing/module.ts. One local price_list fixture of 4000 fictional USD cents for the existing active m30_w2 package, same value as existing staging seed. No price computation or production money logic changed. No invoice/payment/refund fixtures.
- Weekly schedules are Cairo local for this scenario; 100 trial slots across 20 teachers, one trial rescheduled from 13:00 UTC to 18:00 UTC. No teacher double booking oracle includes materialized trials/lessons and weekly Cairo schedules. Full cross-zone DST stress belongs to later stages.
- Expected totals (not measured): 100 leads, 100 qualified, 100 trial-booked families, 99 attended/offered/enrolled, 98 active + 1 stopped subscription, 1 no-show, 1 superseded trial, zero payments. Stage cache remains subscribed_unpaid even after stopping (sales funnel, not subscription state).
- Missing paths are reported separately from failed invariants, not passed tests. SIM-F-022 refund request: billing/module.ts lists payment and payment-request routes only; billing/service.ts explicitly excludes refunds. SIM-F-023 invoice issuance/overdue: GET invoices only, service explicitly excludes invoice issuing; no automatic overdue path. F3 should exercise existing late-payment recording only if supported, label missing paths and do not invent money logic. F3 also owns opt-out/no delivery, reminder planning then cancellation and time-based checks; no live sends. No F3 implementation here.
| ID | Check / scenario |
|---|---|
| SIM-F-005–010 | Real API qualification, booking, group, outcome, report/offer, enrollment; capture response and family on failure |
| SIM-F-011 | Exact funnel, expected census and zero payment conversion |
| SIM-F-012 | Teacher UTC and weekly schedule overlap oracle |
| SIM-F-013 | Exact stage chain, chronology, cache |
| SIM-F-014 | Per-transition audit/outbox/handler completion; reminders and offer/rebook tasks |
| SIM-F-015 | Unavailable teacher rejected; zero inserted trials |
| SIM-F-016 | Duplicate booking rejected; one row retained |
| SIM-F-017 | Conflicting reschedule rejected; valid replacement; retry rejected, one replacement |
| SIM-F-018 | No-show, one open rebooking task and no offer task |
| SIM-F-019 | Duplicate enrollment rejected; one subscription |
| SIM-F-020 | Stop future lessons, one stop event and retry rejected |
| SIM-F-021 | Unexpected harness error |
| SIM-F-022 / 023 | Missing paths, explicitly recorded separately |
Duplicate checks assert state-level idempotence for identical requests, not a claim of general Idempotency-Key support. JSON output records observed metrics and evidence, fails on any implemented invariant violation; no source fixes. No actual F2 runtime results available until reviewer runs npm run test:sim.

## F3 — fixed-clock time advancement (draft)
Base: pilot/simulation-f @ 1fe29c59. Reviewer confirmed F2 typecheck 0, sim passed, CI #139 green; SIM-F-022/023 remain missing paths. F3 Typecheck / Full Suite / Mutations / Simulation: NOT RUN by ChatGPT. No F4. Separate isolated test, unchanged F1/F2/config; fictional seed academy reused from scratch (targeted families, not all 100 in every time scenario).
- Use the real HTTP endpoints, actual D1 transactions and event handlers. Drive N2 stageTrialReminderBatch with explicit trial IDs and WhatsApp eligibility set through family/contact APIs; use N3 drain with only an injected fake adapter selected by N3.5 registry. No provider, no message text, no network, no real delivery. Clock starts Jan 15 and advances monotonically through Nov 1 with selected checkpoints, not every intervening cron tick. The production hook is unwired (SIM-F-035); explicit planner reconciliation is required after trial cancellation; no automatic scheduler coverage claimed.
- Real pending payment requests against two fixed fictional invoice fixtures (existing issuance API absent, SIM-F-023). Q15 reads actual registry settings and request rows at 24h/3d/7d boundaries; fixture keeps advisory marker history in memory only (SIM-F-036, no durable marker storage or scheduler). Catch-up emits only late; repeat produces no marker, no auto-reject, no financial/audit changes. At day 8 admin confirms first request through real API, original paid_at preserved, invoice due Jan 14, one payment/one allocation/one paid stage. No price, discount or total calculation. Duplicate decision rejected; exact create replay returns confirmed; same payment event replay skips. Refund still missing (SIM-F-022). Automatic late-fee/collection/overdue workflow not implemented. No financial review or owner-policy approval implied.
- Queue opt-out and cancellation: planned before due, opt-out uses real family.updated handler; trial cancellation uses real event plus explicit planner reconciliation. Compare queue/tasks/audit/event snapshots on replay. Retry at Cairo 20:58 + default 5 minutes hits 21:03 quiet hours, cancels without a second fake adapter call. Eligible control delivers 24h and 1h once each; suppressed candidates never call adapter.
- Real subscriptions for Sunday/Tuesday in New York at 10:00 and Cairo at 16:00 (same fictional m30_w2 price fixture as F2, no price-write API). Initial generation plus real daily subscription hook and job dispatcher in April/October; repeat completed job ID. Check exact UTC and local times on Mar 1/8, Apr 19/26, Oct 25/Nov 1. Separate real trials in both zones at local 09:00 NY / 16:00 Cairo, one-hour reminder at local 08:00 NY / 15:00 Cairo, exact UTC and fake call timestamps. Independent expected UTC literals and Intl local display. Covers spring/autumn transitions, not every hour or skipped/repeated wall-time slot. No lessons or reminders backfilled during deliberate clock jumps.
| ID | Scenario / evidence on failure |
|---|---|
| SIM-F-024 | Pending request creation through real API, no payment |
| SIM-F-025 | Q15 exact boundaries, highest-only catch-up, repeat suppression, unchanged financial snapshot and no auto-reject |
| SIM-F-026 | Late payment confirmation, invoice paid, paid stage, immutable original paid_at, request and event replay |
| SIM-F-027 | Actual queue planning, early drain no-op, repeated planning unchanged |
| SIM-F-028 | Opt-out cancels queued reminder and open reminder tasks |
| SIM-F-029 | Trial cancellation, queue reconciliation, repeated event dispatch |
| SIM-F-030 | Fake delivery once, cancelled/opt-out candidates never sent |
| SIM-F-031 | Retry crosses quiet hours and cancels with one adapter attempt |
| SIM-F-032 | Next-day 1h reminder planning only for eligible family |
| SIM-F-033 | Exact UTC/local recurring lessons across DST and real generation job replay |
| SIM-F-034 | Exact UTC/local one-hour reminder timing across DST |
| SIM-F-037 | Final idempotence, no open lesson conflicts, no unfinished events |
| SIM-F-038 | Unexpected harness error |
| SIM-F-022/023/035/036 | Missing paths separately reported, not passed invariants |
Expected (not measured): 2 requests (1 remains pending, 1 confirmed), 1 payment, 12 DST lesson observations, 12 DST reminder observations, 15 fake adapter calls total (2 control deliveries + 1 retryable + 12 DST deliveries), no suppressed-family sends. JSON output includes observed metrics and failure evidence. No source fixes. Money logic reviewed by ChatGPT only, not an independent human review.

## F4 — concurrent operations, atomic rollback and failure recovery (draft)
Base: pilot/simulation-f @ 1110e18. Typecheck / Full Suite / Mutations / Simulation: NOT RUN by ChatGPT. F1–F3 unchanged. Separate isolated test `test/simulation/concurrency.sim.ts`, actual HTTP authorization and local D1, same fictional academy seed and fixed clock. Parallel requests start via Promise.all; precise internal interleaving is not forced or guaranteed. No live calls, source fixes, deployment, new owner policies or change to billing logic.
- Competing bookings (teacher, child, trial versus recurring subscription), stale card edits and stage predecessors, and duplicate enrollments require a single successful mutation and a 409/conflict loser. A fixed fictional 4000 USD-cent price fixture is used as in F2/F3. No general subscription idempotency-key guarantee claimed.
- Fixed fictional invoice (issuance still missing, SIM-F-023); identical payment request replays must both return the same pending request, two distinct pending requests competing for one invoice must allow only one confirmation. Check payment/allocation/invoice, request status, paid stage, audit/event counts and rejected retry snapshot. No direct payment path, refund or price computation. Money logic reviewed by ChatGPT only, not an independent human review.
- Explicit TxImpl D1 batch failure after a staged family update, audit and event uses a deliberately invalid contact INSERT with a fresh ID. Compare full table snapshots. For outbox, the real task handler runs in a test-local runtime wrapper, then an impossible commit guard is added; real pipeline handler is not replaced. First recovery races two dispatcher calls; terminal failure deliberately remains after five attempts, with exactly one system alert and audit. For the real daily lesson generation job, inject a constraint failure after real writes are staged using a deliberately incomplete lesson INSERT with a fresh ID. Check unchanged business/audit/event snapshots and cursor/progress, then retry using unwrapped runtime, concurrent claim and replay. These are controlled faults in test only, not actual provider failures or proven crash/lease-expiry recovery.
- No changes to F1–F3, shared harness, configuration, production modules or handoff/decisions. F4 covers a selected set of races, not exhaustive race scheduling, CPU, Cloudflare quota, auth login/2FA or provider exactly-once delivery. Existing missing paths SIM-F-022/023/035/036 remain open. Report actual mismatches as findings; never relax an invariant just to pass. No runtime findings claimed yet.
| ID | Expected check (not measured) |
|---|---|
| SIM-F-039 | Overlapping teacher booking: one trial, event, audit and winning family stage |
| SIM-F-040 | Same child, different teachers: one booking/event |
| SIM-F-041 | Stale family edit: winner preserved, one audit/event and no replay effect |
| SIM-F-042 | Concurrent stage predecessor: one chain link, audit, events and cache |
| SIM-F-043 | Duplicate enrollment: one subscription, two schedules, four initial lessons |
| SIM-F-044 | Trial versus subscription overlap: exactly one booking path commits |
| SIM-F-045 | Identical payment request replay, competing full allocation confirmations, one payment/paid stage; loser pending |
| SIM-F-046 | Actual D1 constraint failure rolls back business, audit and outbox writes |
| SIM-F-047 | Real task handler staged failure, concurrent retry, completed handler not repeated, terminal alert once |
| SIM-F-048 | Real generation job failed batch, unchanged cursor/progress/effects, concurrent recovery and replay |
| SIM-F-049 | Only deliberate terminal event remains, all jobs done |
| SIM-F-050 | Unexpected F4 harness failure |
Expected metrics are printed as JSON with actual response/row evidence on assertion failures. Reviewer to run `npm run typecheck`, `npm run test:sim` and unchanged normal suite; record actual results separately. New SQL uses short bounded statements, no generated OR chains or compound SELECT lists; runtime limits still require verification. No F5/F6 implementation here.

### F4 review follow-up — SIM-F-041 oracle and per-scenario reporting
Reviewer at 87c56f2: typecheck 0 errors; F1–F3 pass (3/3); original F4 fails with SIM-F-041, "expected 3 to be 1". Source analysis: seedAcademy creates child profiles through POST /families/:id/children; families/create-ops.ts queueChild emits family.updated with fields=['children'] for each. The original F041 counted all family.updated rows for the seeded family, not the PATCH delta. The preceding [200,409] race and winning row assertions did not fail according to the reported evidence; the later stale replay assertion was not reached. The three events are consistent with two seeded child events plus one PATCH. This is an oracle error, not evidence of a stale write. F041 now checks baseline seed events, exact single new event (fields=['next_step']), exact single new domain audit with before/after, response token and winning stored row, preserved prior history, and explicit stale 409/conflict plus unchanged rows/audit/outbox/handler receipts. No assertion of safe writes was removed.
Version contract: GET/PATCH return family.updated_at as an ISO UTC timestamp; families/ui/client.ts versioned() sends expected_updated_at in JSON, not an integer revision or HTTP ETag. families/service.ts updateFamily rejects a mismatched token before writes and uses tx.expect plus UPDATE WHERE updated_at=expected; worker/tx.ts rechecks inside the atomic batch. Stage cache updates intentionally do not bump updated_at.
Static gap (unverified runtime, separate from the observed F041 failure): timestamp-only versioning is not guaranteed to advance. If the write's now.toISOString() equals the existing updated_at (same millisecond), the token can remain unchanged and another write with the same token may pass the guards. Delayed requests can also supply a captured timestamp that is not strictly monotonic. Do not claim universal stale-write protection; F041 uses a deliberately advanced clock and asserts the token changes. TODO(Claude Code/owner): reproduce same-timestamp writes and evaluate a strictly advancing version/revision contract in a separately authorized production review. No production fix here.
F4 now exposes SIM-F-039–050 as separate sequential it() cases, with one beforeAll academy/price seed and per-case clock, runtime, metrics and failure output. F048 creates its own subscription rather than depending on F043. F047 covers transient recovery; terminal failure/alert assertions moved to F049 alongside the final consistency check (same invariants; independent terminal booking). F050 checks the baseline harness census and logs setup errors if beforeAll fails. Cases use disjoint family/teacher fixtures except shared baseline price; F049 still checks global consistency for any accumulated state in the suite. No config, original tests, or shared harness changes. New revision typecheck / simulation / full suite / mutations NOT RUN by ChatGPT. Reviewer to verify all individual cases; no new runtime result claimed.

### F4 accepted (reviewer)
Reviewer at 5ccecee: typecheck 0 errors; test:sim 15/15 (F1–F3 + twelve F4 cases). Accepted by owner. Prior timestamp-only versioning gap remains a static review item, not resolved by acceptance. No new run by ChatGPT.

## F5 — privacy, permissions and financial invariants (draft)
Base: pilot/simulation-f @ 5ccecee. Separate sequential suites with one full fictional seed per file, per-case clock and independent case results. Real application HTTP, existing RBAC and read paths; identity seam is test-only (no login/2FA proof). Only fixed local starting prices/invoices and one synthetic open conflict are seeded by SQL; all financial decisions, price selection, subscription changes, note creation/resolution, merge and erasure use existing HTTP routes. No accounting-1 assumptions, no direct money manipulation beyond fixed input fixtures, no production fix or external provider. Money logic reviewed by ChatGPT only, not an independent human review.
| ID | Expected invariant / evidence (not executed) |
|---|---|
| SIM-F-051 | Sales own families, marketing phone omission in list/detail, forbidden/no-write requests |
| SIM-F-052 | Teacher own profile/trials/subscriptions/lessons, denied cross-teacher write, positive own attendance; pilot sales trial all scope explicitly respected |
| SIM-F-053 | Authorized subscription price/notes, raw API omission for other roles, aggregate marketing report, sales team report denied until scope defined |
| SIM-F-054 | Sales raw lesson list must omit personal note (static finding below; strict assertion) |
| SIM-F-055 | Sales raw resolved conflict list must omit personal note (static finding below; strict assertion) |
| SIM-F-056 | Opt-out cancels existing trial contact tasks and suppresses new ones |
| SIM-F-057 | Two-hop merge, erase family/child/contact/trial plan, retain IDs/history/amount, block restoring PII |
| SIM-F-058 | Exact 90% warning once, above max blocked except admin with audited reason |
| SIM-F-059 | Exact 100% block including admin without reason; admin reason audited (static finding below; strict assertion) |
| SIM-F-060 | USD split partial/settlement, separate EGP payment, one conversion after first confirmation, replay and overpayment guard |
| SIM-F-061 | Integer/positive/supported currency/allocations/foreign invoice validation, uniform conflict and atomic non-effects |
| SIM-F-062 | Maker-checker, rejection requires catalog/note, no payment or conversion; list omits note |
| SIM-F-063 | Existing admin direct route only, exact replay, key/reference collisions, stored hashes |
| SIM-F-064 | Future-effective fixture prices, same-package snapshot, different-package new price, pause/resume/stop unchanged, no payment |
| SIM-F-065 | Creator-scoped mine read, no spoofing, admin-only detailed billing, raw response omits hashes/notes |
| SIM-F-066 | Billing merge ownership, erasure retains amounts/allocations/status and removes rejection note |
| SIM-F-067 | Current pilot defaults (10 allocations, 5 min future skew, 7 day sales backdate); invalid requests atomic |
### Static findings — runtime confirmation pending
- F054/F055: personal fields classified in worker/privacy.ts (lessons.note / lesson_conflicts.note); subscriptions/service.ts lessonViews and conflictView unconditionally project note with no auth-based redaction, while subscriptionView explicitly gates pause_note/stop_note and UI lesson/conflict detail does not show raw notes. Sales has subscriptions.read=all. A nonempty admin-written note should be absent from sales HTTP; likely leaks today. Severity: privacy review priority high before real data. Strict tests deliberately remain failing if observed; no invented decision for teacher own notes. Owner/Claude to confirm permitted note viewers and enforce server-side omission.
- F059: CLAUDE §6 / TASKS task 7 specify blocking on reaching 100% except administration with recorded reason. booking.ts checkCapacity uses total > max (not >=) and total > before; therefore exact 100% may be accepted for coordinator without reason and no override audit. Strict test expects 409 and unchanged snapshots. Severity: medium, policy mismatch; above-limit control F058 separate. Owner/Claude to review, no change in F5.
- Sales trial all scope is an explicit pilot owner decision in permissions.ts, not an accidental leak; sales report team scope remains fail-closed pending owner definition. Existing F4 same-timestamp token concern remains open.
- Missing paths: invoice issue/overdue, refunds, discount computation, price-write API, full revenue/accounting/reporting and production policy decisions not implemented on this branch; no invented endpoints, no claims about those modules. Fixtures only make available the input records needed by existing payment/subscription HTTP paths. F3 durable markers and auto notification planning gaps remain. No import or exhaustive privacy registry verification in this focused F5 simulation (existing tests unchanged).
Typecheck / Simulation / Full Suite / Mutations: NOT RUN by ChatGPT. F054/F055/F059 are expected to reveal the above static discrepancies if fixtures and runtime reach assertions; do not count as passes or relax invariants. Reviewer to run typecheck and test:sim and record actual per-ID findings; F6 not started. Pre-push static checklist: inspect TypeScript against current response contracts; existing F1–F4 and original tests unchanged; IDs 051–067 unique; new SQL uses bounded scalar/aggregate expressions and json_each for ID lists, no compound SELECT or long generated OR chains; D1 runtime limits still require reviewer verification.

### F5 reviewer verification and open findings (supersedes static-only status above)
Reviewer at e57048b: typecheck 0 errors; test:sim 29 passed, 3 failed (SIM-F-054/055/059). Reviewer reproduced the three discrepancies; all other F5 and F1–F4 cases passed. Findings remain OPEN; no production fix in this commit.
| Finding | Severity | Confirmed observation / production source at e57048b | Fix owner / acceptance |
|---|---|---|---|
| SIM-F-054 | High | Sales receives personal lesson note via GET /lessons; src/modules/subscriptions/service.ts:139–150 (unconditional note at 148). | Claude Code — subscriptions backend/privacy; owner confirms note visibility policy; preserve legitimate read scope and omit restricted personal notes in raw HTTP. |
| SIM-F-055 | High | Sales receives personal conflict-resolution note via GET /lesson-conflicts; src/modules/subscriptions/service.ts:559–565 (unconditional note at 563). | Claude Code — subscriptions backend/privacy; owner confirms note visibility policy; preserve legitimate read scope and omit restricted personal notes in raw HTTP. |
| SIM-F-059 | Medium | Coordinator can book to exactly 100% weekly teacher capacity without recorded admin override; src/modules/subscriptions/booking.ts:60–64 uses total > max, not >=. This is capacity, not a financial discount. | Claude Code — subscriptions booking; enforce CLAUDE.md:206 and TASKS.md:129 (task 7), admin/owner with recorded reason only, preserve safe non-increasing changes and existing atomic guards; rerun F058/F059. |
Privacy interpretation: CLAUDE.md:412 grants sales read access to subscriptions/schedules/attendance, permissions.ts:128 grants subscriptions.read=all; neither explicitly resolves lesson/conflict free-text visibility. CLAUDE.md:429–431 requires server-side enforcement for row scope and restricted financial/phone fields; worker/privacy.ts:127–139 classifies both notes as personal; subscriptions/service.ts:84–86,122 uses an explicit admin/coordinator note gate for pause/stop notes (TASKS.md task 7 L-05). Raw disclosure is real; treating sales as unauthorized for these personal notes is the conservative test policy pending explicit owner confirmation, not a claim of an already explicit per-field rule. Do not remove sales' legitimate read permission or decide teacher-own note visibility here.
Vitest package-lock.json pins vitest and @vitest/runner 4.1.12; official v4 test API https://v4.vitest.dev/api/test#test-fails documents it.fails and inversion. Only the three named IDs register with it.fails; strict test bodies retained, no skip/todo, each title includes the finding ID and OPEN FINDING. A safe behavior pass becomes an unexpected pass (suite failure) and requires review/removal of the marker. Expected-failure inversion accepts any thrown error, so inspect the logged evidence and do not count unrelated setup failures as reproductions or the three expected failures as fixed invariants. Expected next run: 29 normal passes + 3 expected failures (32 cases; CLI may aggregate expected failures into passing counts). New revision not run by ChatGPT. No F6 changes in this commit.

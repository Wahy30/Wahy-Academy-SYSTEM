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

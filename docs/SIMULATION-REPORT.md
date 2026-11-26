# Simulation — F1 harness (draft, unapproved)
Base: pilot/backend-config-1 @ 109ef32824321c3cee243db9acf149300dfa782c.
Status: implementation only; no simulation result claimed. Typecheck / Full Suite / Mutations: NOT RUN. Simulation: NOT RUN. Money logic: reviewed by ChatGPT only, not an independent human/Opus review.

## Run
`npm run test:sim` — separate Vitest/workerd config, local D1, real migrations from migrations/, existing read-only migration setup. No remote D1, no deploy, no external sending, no billing/settings changes, no real data. Normal test discovery excludes *.sim.ts. No F2 scenarios or production fixes.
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

The runner prints a JSON report with observed metrics and findings, then fails if any finding exists. IDs identify reproducible checks, not confirmed defects until a run supplies evidence. No source fix is made. Capture the first real output, investigate failed checks and review before F2. Local runtime behavior is not a staging CPU or quota measurement.

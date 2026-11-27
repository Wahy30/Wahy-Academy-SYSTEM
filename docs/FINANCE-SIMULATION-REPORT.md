# Finance simulation — Phase I (pilot, implementation only)
Base: pilot/accounting-1 @ 7e85faeb08c6ed010793500f9fea149103ba8817; separate pilot/finance-sim. No changes to accounting-1, simulation-f, src, migrations, original tests or configuration. Fictional amounts in USD cents / EGP piastres, no real payment, API provider, network, deployment, merge, spend or owner policy approval. Reviewed by ChatGPT only, not an independent human review.
## Scope and reproducible scenario
Service-level pilot: billing/module.ts:8–19 exposes older payment/request routes but not Phase C–G operations. Call the real exported services with fresh authorized owner/admin Tx and local migrated D1, actual outbox dispatch on invoice/payment. No invented routes or HTTP/auth-login claim. Bootstrap three fictional users, create two fictional families via existing test helper, then seed teacher/child/subscription inputs using local SQL, same shape as original invoice tests. No direct financial document inserts or removal of triggers. Source flags enabled by owner service locally; existing unconfirmed discount cap (2000 bps admin) and mappings unchanged; use 1000 bps invoice discount. Deterministic business dates Jan–Mar 2026, UUIDv4 fixture keys; production-generated ULIDs/crypto IDs not deterministic. Date-only fake clock; no fake timers for elapsed time.
| ID | Scenario and expected result (not run) |
|---|---|
| SIM-FIN-001 | Jan invoices USD 10000 / EGP 20000 gross, 10% discount, USD 3000 partial and EGP 18000 complete, cross-currency allocation rejected. |
| SIM-FIN-002 | USD 1000 credit note against open debt; USD ad spend API-shaped normalized observation 1000, restatement 800 (-200); actual ingest and ledger backfill; no external API call. |
| SIM-FIN-003 | Jan software USD 1000 / paid 400; training EGP 2000 / paid 1000; payroll USD 2400 / paid 1000. |
| SIM-FIN-004 | Close Jan on Feb 1; late Jan gateway fee USD 500 requires explicit late_expense deferral into Feb 1. Closed posting blocked for each currency. |
| SIM-FIN-005 | Feb invoices and receipts USD 4000 / EGP 6000; one USD cash_correction reversal (no real cash). |
| SIM-FIN-006 | Marketing EGP 3000 / paid 1500; other expense USD 700 unpaid void; second payroll EGP 6000 / paid 2000. |
| SIM-FIN-007 | Close Feb on Mar 1; Mar invoices USD paid 9000, EGP partial 7000; sixth expense charity EGP 800. |
| SIM-FIN-008 | Six invoices, six expenses, two payrolls, Jan/Feb closed, Mar open; final independent oracle. |
| SIM-FIN-009 | Strict final adversarial probe: recording a payment against an open invoice with paid_at in closed January must reject atomically. Static risk below; expected safe behavior, NOT marked it.fails without reviewer authorization. |
## Invariants and expected ending balances
At every settled business step: every posted journal has at least two valid integer lines, balances within its header currency, no draft/orphan header; SQL trial balance by posting month/currency/account equals independent JS line grouping and independent expected debit/credit movements. Invoice credit read, expense/payroll document reads checked against expected outstanding for all documents; receivable, expense payable (including ad payable) and salary payable checked per currency against those balances. ReconcileLedger and each of its 11 registered views checked empty. Replay exact supported creation/confirmation/payment/correction inputs and compare persisted domain/audit/event snapshots; outbox duplicate dispatch skipped; stale close version rejected. Invoice draft creation does not expose an idempotency key; only confirmation replay is tested, not draft-create idempotency. A deliberate intermediate missing posting is asserted after payment recording / ad ingest and resolved through actual dispatch/backfill before checking settled reconciliation; no claim of atomicity across those separate production operations. Sequential cases share chronological state; prerequisite guard prevents cascading misleading passes.
| Currency | Receivable | Expense payable (incl. advertising) | Salary payable |
|---|---:|---:|---:|
| USD | 14000 | 1900 | 1400 |
| EGP | 23000 | 3300 | 4000 |
No totals across currencies. These are expected values, not run results. No FX, refunds, automated payroll calculation, revenue recognition policy, tax/charity policy, actual paid services or source activation outside test D1.
## Findings register (static, pending verification)
| ID | Severity | Evidence / source at 7e85fae | Proposed owner / next action |
|---|---|---|---|
| SIM-FIN-009 | Unrated — TODO(owner) | service.ts:26–40 checkPayment validates date future skew and invoice/family/currency/balance but no period-lock check; service.ts:43–69 commits payment/allocation/event before ledger handler; ledger-legacy.ts:35–53 derives posting date from paid_at and stages journal; migrations/0033_ledger_period_actions.sql:35–41 refuses journal insert in locked month. A late-recorded historical cash receipt may persist without ledger posting; user-requested strict invariant probes it last. | Claude Code billing/payment + ledger integration: reproduce and decide authorized late-receipt handling, including atomic commit guards and request-confirm path. No production change and no expected-failure marker yet. |
| Phase H | Not rated — missing path | billing/module.ts:8–19 has no unified ledger reports/drill-down HTTP routes. | Later Phase H integration: compare actual trial balance/report/drill-down to the independent oracle; no fake report implementation. |
## Run and review
This branch has no test:sim script and vitest.config.ts includes only *.test.ts. User restricted tracked files to finance.sim.ts, finance-*.ts and this report, so no config/script change. To run in workerd with original migrations/config, create an **untracked temporary** config in repo root, execute installed Vitest, then remove it:
```sh
printf '%s\n' "import config from './vitest.config'; export default {...config,test:{...config.test,include:['test/simulation/finance.sim.ts']}};" > .finance-sim.local.config.ts
npx --no-install vitest run --config .finance-sim.local.config.ts
rm .finance-sim.local.config.ts
npm run typecheck
npm test
```
Do not commit temporary config. Runtime/typecheck/full suite NOT RUN by ChatGPT. Existing tests may not exercise new .sim.ts under normal discovery. Pre-push checklist: read exact service contracts and test fixtures, explicit TS return/generic/closure and loop-carried types, unique SIM-FIN-001–009, bounded SQL with no compound SELECT expansion, read-only model checks, real Tx, verify allowed-path diff/base/HEAD. D1/view performance and TS correctness still require reviewer run. If an error is an oracle mistake fix only test; if genuine report file:line and keep strict. Next queue: verify exact commit, capture per-ID results, document actual findings, then add Phase H after its services exist and owner approves integration.

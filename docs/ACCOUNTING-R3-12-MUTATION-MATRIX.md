# R3-12 — migration mutation matrix (0057–0061, 0042:20)

Baseline `a8b0078`: engineer reports typecheck 0, 1687 worker tests including src, one xfail (B3f), all 13 R3-11 tests pass. No production change, migration, owner decision or original test change. **Verified at `05ba712`:** the engineer ran all 21 new R3-12 tests successfully; the worker suite reported 1708 tests including src, with one expected failure (B3f). The reviewer agent run relayed via the 010 account reran the 21 tests. In addition, seven real migration-file mutations were reported killed by their corresponding named regression tests (0057 ×2, 0058 ×1, 0059 ×2, 0061 ×2). Independent review of `05ba712` subsequently reported 24 additional mutations killed, zero survivors and no blocker in the reviewed R3-12 mutation scope. The only unmutated items in that review are 0059:11 and the 0060 partial expression index (0060:3–4). These are engineer/reviewer-reported results, not a new execution by ChatGPT. Money logic reviewed by ChatGPT only, not an independent human review.

## How to read the matrix

New tests are in [test/accounting-review-3-migration-mutations.test.ts](../test/accounting-review-3-migration-mutations.test.ts). IDs below are unique prefixes of the registered test names; loop variants include the actual trigger/source name. They read installed SQL from sqlite_master. Each isolated predicate probe checks an independently expected baseline, modifies one exact SQL anchor, checks the opposite result (or expected changed issue set), and checks the unmodified result again. Valid controls test the positive path. CTEs contain fictional source facts, not modified production rows. Some fixtures intentionally violate other guards to isolate defense-in-depth; a predicate flip is not necessarily a reachable whole-schema mutation kill. M59h uses actual trigger copies on a disposable test-only table. No original trigger is dropped by the isolated test suite. The separately reported seven real migration-file mutations are distinct from those in-test predicate copies. No claim of complete end-to-end mutation coverage.

## Matrix — original migration line numbers at a8b0078

| File:lines | Predicate / mutation | Test name prefix / expected failure |
|---|---|---|
| 0057:3–8 | expense confirmed deferral scope, nonnull reason, first day, month distance 1..120, Cairo start/end/future/coverage, open target, all intervening months | M57 billing_expense_deferral_first_open; each named probe flips, exact 1/120 controls pass |
| 0057:9–14 | payroll equivalent (period_end rather than expense_date) | M57 billing_payroll_deferral_first_open |
| 0057:15–20 | ad spend equivalent (entry day), nonnull reason | M57 billing_ad_spend_deferral_first_open |
| 0057:7,13,19 | inclusive original and exclusive target month in lock count; ad entry correlation | M57/M59i month count range and source/lock correlation decoys |
| 0042:19–21 | confirmed scope; same day requires NULL reason; later month requires non-NULL reason; no same-month date change | M42 0042:20 confirmed date and NULL/non-NULL reason branches |
| 0058:2–4 | changed created_at only, receipt belongs to invoice, no-op and unreceipted scope | M58 0058:3 receipt scope and immutable created_at |
| 0059:7 | original_date canonical | M59e 0059:7-12 actual table CHECK predicates and boundary controls |
| 0059:8 | posting date canonical, day 01, later month | M59e |
| 0059:9 | fixed deferral reason | M59e |
| 0059:11 | canonical UTC strftime equality; length 24 redundant for supported canonical values (see below) | M59e isolated predicate coverage; unmutated in independent migration-file review |
| 0059:12 | human actor string format | M59e |
| 0059:15–18 | unconditional no UPDATE/DELETE, even no-op update | M59h 0059:15-21 no-op UPDATE, DELETE and REPLACE on isolated trigger copies; existing R2-06 historical disabled-source refund backfills once with immutable evidence and exact Cairo reports |
| 0059:19–21 | duplicate id/refund_id/journal_id OR branches; REPLACE cannot overwrite evidence | M59a 0059:20 duplicate identity / refund / journal replacement predicates — REPLACE trigger mutants killed by M59a only, not M59h |
| 0059:22–27 | exact refund identity, unlinked credit, chronology, original Cairo date/start/end; exact journal id/source/id/kind/status/currency/reversal/date/time/actor; active nondeleted owner/admin | M59b 0059:23-26 exact refund source, journal and authorized actor predicates |
| 0059:28–31,33 | covered Cairo date, not future, 1..120, correct original period action/latest version, open target | M59c 0059:29-32 calendar, 1..120, lock identity, target and all intervening months |
| 0059:32 | contiguous locked months: count comparison | M57 and M59i only; count-comparison mutants not killed by M59c |
| 0059:34–38 | two lines, exact refund/entry identity, currency, cash/asset/no-category/no-reversal/debit0/credit amount; returns/category/version/account/type/no-reversal/debit amount/credit0 | M59d billing_refund_deferral_lines; M59j for other line-parent and account/category join probes only (account_id join-drop attribution below) |
| 0059:40–49 | unlinked and active refund only; exact source journal/header/actor/date, covered Cairo day, open period, two matching lines | M59d billing_refund_active_journal; M59j for other probes only |
| 0059:37,48 | account_id join drop in the lines and active_journal triggers | M59d (billing_refund_deferral_lines / billing_refund_active_journal) only; not M59j |
| 0059:51–54 | original/posting date projection, no-evidence path; unlinked, original Cairo day, reason, exact journal header, immutable legacy/versioned close proof | M59g 0059:51-54 posting-date evidence CASE, journal identity and historical lock proof |
| 0059:57–70 | invalid_source / missing / amount_mismatch WHENs, journal/date/deferral identity, count and exact matching line fields | M59f installed refund issue WHEN branches and matching predicates |
| 0060:3–4 | partial expression index (not an integrity predicate; dropping it is a query-plan/performance mutation, not expected to change returned facts) | unmutated in independent review; no semantic kill claimed |
| 0060:7–8 | payment-create OR allocation-create scope, payment/ID/entity/action/JSON matching | M60a 0060:7-14 audit creation scope, counts and exact allocation fields; M60c 0060:7-14 each audit evidence selector ignores decoys independently |
| 0060:10–11 | count of creation evidence versus live allocations, deleted_at exclusion, entity/action/payment JSON decoys | M60a, M60c |
| 0060:12–14 | every allocation proof must match current id/payment/live/invoice/currency/amount/status; malformed JSON guarded | M60a, M60c |
| 0060:17–30 | invalid_source facts/audit/posting-date evidence, missing, amount_mismatch journal/date/deferral identity, line count, role/category/currency/debit/credit/mapping/reversal | M60b installed payment issue WHEN branches and matching predicates |
| 0061:3–8 | changed payment family, exact deferral scope, live canonical destination and recursive ancestors | M61 billing_deferred_payment_family_immutable |
| 0061:9–17 | changed invoice family, no receipt/no managed history, exact posted issue source/id/kind/status, live canonical destination and recursive ancestors | M61 billing_posted_legacy_invoice_family_immutable |

## Verified real migration-file mutation runs

Reported by the engineer and reviewer agent run relayed via the 010 account: each of the seven real migration-file mutants was killed by its corresponding named test. The report available for this documentation update gives the per-file counts, not the exact edited SQL anchors or individual failing test names. The right column locates the named test families in the matrix above; it is not an invented one-to-one mapping of the seven executed mutants.

| Migration | Reported kills | Named regression test family (see matrix) |
|---|---:|---|
| `0057_deferral_first_open.sql` | 2 | M57 (expense/payroll/ad-spend first-open predicates), M57/M59i |
| `0058_issued_invoice_created_at_immutable.sql` | 1 | M58 0058:3 receipt scope and immutable created_at |
| `0059_refund_posting_deferrals.sql` | 2 | M59a–M59j (including M57/M59i) |
| `0061_deferred_payment_and_posted_invoice_family_immutable.sql` | 2 | M61 billing_deferred_payment_family_immutable; M61 billing_posted_legacy_invoice_family_immutable |
| **Total** | **7** | Reported real migration-file kills only; no additional kills inferred for 0042 or 0060. |

## Existing service / DB integration probes (engineer-verified baseline)

| Existing file | Registered test name | What it exercises |
|---|---|---|
| test/accounting-review-2-deferral-db.test.ts | R2-07 A08: DB rejects invalid deferral 2026-03-02 for [expense/payroll_accrual/ad_spend]; corresponding 2040-01-01 cases | Actual D1 rejection, atomic unchanged state. These cases combine violations; alone they do not isolate first-day, 120-month or no-future mutations. |
| test/accounting-review-2-invoice-date.test.ts | R2-08 A06: receipted invoice cannot silently change recognition month before backfill | Actual receipt and recognition date, but alternative backfill rejection may mask the direct write guard; M58 isolates it. |
| test/accounting-review-2-family.test.ts | R2-09 P02/A06: unrelated family must not acquire both sides of a deferred receipt; R2-09 both guards reject standalone ownership changes; audited multi-hop merge and exact replay still work | Actual ownership updates, rollback and audited canonical merge; paired batch alone can mask one guard; standalone probes require both. |
| test/accounting-review-2-legacy-refund.test.ts | R2-06 owner policy: a refund after close must not leave a recorded cash-out with no eligible ledger posting; R2-06 historical disabled-source refund backfills once with immutable evidence and exact Cairo reports | Actual close/refund/backfill, date evidence, replay, no update/delete, report. |
| test/accounting-review-2-allocation.test.ts | R2-05 A06: compensated allocation drift must not silently change exact replay | Real 100/200 -> 120/180 change with unchanged total, audit-backed invalid_source, exact replay rejection. |
| test/accounting-review-3-invariants.test.ts | R3-04 privacy erasure retains recorded allocation evidence and financial reconciliation | Valid audit evidence survives erasure and reconciliation. |

## Overlap, redundancy and remaining boundaries

- 0057 lower month bound overlaps the later-month date/reason guards (0042:20 for expenses, equivalent payroll/ad-spend guards). Target-open overlaps posting-open/posted-journal guards; original lock overlaps the original-month close guard. Those overlaps do not justify deleting 0057; M57 isolates their defensive behavior. The 121-month scenario locks every prior month and uses a later valid creation date, so the upper-bound probe is not masked by a gap or future date. Same concept for 0059:29.
- 0058 managed invoice created_at is independently frozen by 0035:171. 0058 protects receipt-backed legacy invoices too, so it is not globally redundant. 0061 invoice scope exclusions deliberately avoid duplicating 0035 and 0056:5–11; no receipt and no managed history are *scope* restrictions, not blanket protection of all legacy imports. Removing them can reject an otherwise permitted update in an isolated predicate but may not alter whole-schema behavior for already protected invoices. Canonical lineage trusts stored families merge edges; no privileged-writer authorization claim.
- 0059:8 later month/day overlaps the period/source check, but the date CHECK has independent DDL semantics. 0059:11 length 24 is implied by equality to the canonical strftime format for supported four-digit UTC dates. Removing just length should not permit a canonical value of a different length. NOT NULL remains independent of SQLite CHECK's NULL-pass rule. 0059:4–6,10,14 are PK/NOT NULL/UNIQUE/FK/index declarations, not additional CHECK/WHEN predicates; foreign-key and uniqueness enforcement are existing SQLite invariants, not claimed mutation-tested here. The no-replace trigger is not redundant with UNIQUE: INSERT OR REPLACE can replace a conflicting row. M59h explicitly probes that distinction on isolated trigger copies, but the independently reviewed REPLACE trigger mutants were killed by M59a, not M59h.
- Several 0059 source/header/line checks overlap 0030/0033 journal construction and 0029 refund admission (e.g. positive one-sided lines, currency, category/account type, immutable source/journal). Isolated CTEs can exercise inconsistent historical facts even when the normal service cannot construct them. That is defense-in-depth, not proof of a reachable service vulnerability. No conclusion that any other condition is redundant without a whole-schema mutation experiment.
- 0059:29 repeats the Cairo scalar lookup for NULL and future comparison. The individual interval terms in the second lookup are not independent when the first rejects missing calendar coverage; the interval coverage and future checks are tested as distinct behaviors. The 0059:51–54 evidence view independently detects drift; current open/closed status is intentionally not rechecked for already committed historical deferrals.
- 0060 exact evidence matching is conditional on existing create audit evidence; no-evidence imports remain A06. The matching field JSON guards repeat the same valid JSON required by the outer payment-id selector. They are logically overlapping for selected well-formed rows, but SQL evaluation order is not a security/availability guarantee; keep them. The two count/matching live-row filters are independently probed. The partial index is a performance concern; use EXPLAIN/staging measurement rather than assert different facts when it is removed.
- This is a source-level predicate test suite, not AST mutation testing. It is not exhaustive operator mutation testing: arithmetic subexpressions, planner-dependent equivalent rewrites, every nested correlation in the posting-date projections, or each DDL constraint independent of the requested CHECK/WHEN scope are not certified by it. No new production finding is claimed; no speculative it.fails. The 21 tests, seven initial real migration-file kills and 24 additional independent-review kills above are verified as reported, with zero survivors in the additional review. Only 0059:11 and the 0060 index were unmutated in that review. Further whole-schema mutations, if needed, must be run separately on an isolated checkout.

## CI

Engineer and reviewer agent run relayed via the 010 account confirmed R3-11 stress-file wall-clock of approximately 97–170 seconds for the single file, depending on the machine. CI needs a longer chunk timeout or smaller/split chunks; this is local runner wall-clock, not Workers CPU or free-tier evidence. Do not weaken page sizes, coverage or timeouts based on an unmeasured production assumption.

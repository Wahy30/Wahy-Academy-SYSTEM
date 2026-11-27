# Accounting constraint coverage — 0045–0061 (R3-17)

**Delegation attribution — unverified:** the retained wording `delegated by Ahmed, the user` is an unverified attribution, not evidence of a historical delegation, legal ownership, authorization or owner approval. Review evidence is separate and scoped to the actual run/review and SHA, or explicitly unknown SHA.

Proposal-label delta from `pilot/docs-label-unify-2` (`b2bc4725f652ba3cda7a92e5e0c746298fa1e431`), reconciled on the current documentation line: the label does not imply a review; record review evidence only where it exists, with the reviewed part/scope and exact SHA (or explicitly unknown SHA). Historical verdicts, pending/unverified attribution, owner decisions and newer evidence are preserved; no Git merge or runtime change.

Technical review inventory only. No owner approval, production change or qualified accounting/legal review is implied. Money logic reviewed by ChatGPT only, not an independent human review. Baseline: engineer reported 1719 tests including src at the preceding R3-16 head. New probes are authored for engineer execution; no new runtime count or successful execution is asserted.

**Reading the table:** filenames are relative to test/. P = installed predicate probe (fictional CTE facts; the named test checks the specified condition against independently expected outcomes; selected probes also evaluate an isolated edit and original control). D = installed DDL copy or actual database constraint probe. B = existing behavior test; not evidence that a particular source edit changes the result. V = engineer/reviewer-reported source edit results, only where specifically established. "No test" means no independently identified edit-sensitive test for that operand, not that no behavior test exists. R3-17 is deliberately scoped to the most material gaps; it is not exhaustive operator or AST coverage. A proof about an isolated predicate is not proof about the entire database. All prior tests remain unchanged.

New file for every R3-17 label below: [accounting-review-5-constraint-coverage.test.ts](../test/accounting-review-5-constraint-coverage.test.ts). Earlier R3-12 labels refer to [accounting-review-3-migration-mutations.test.ts](../test/accounting-review-3-migration-mutations.test.ts); see [R3-12 matrix](ACCOUNTING-R3-12-MUTATION-MATRIX.md) for individual operands and independently reported edits. Line numbers refer to the original migration files. All constraints introduced or replaced in the requested interval are inventoried; ordinary nonunique indexes and views are noted separately.

## Constraints

| Migration:lines | Constraint | Relevant test / probe | Coverage / remaining boundary |
|---|---|---|---|
| 0045:5–8 | ledger_journal_known_source_once | R3-17a (P); accounting-aud-005.test.ts (B) | Known source + same ID across posting kinds, unrelated/custom controls. No test for removing each individual source literal. |
| 0046:5–13 | billing_invoice_reverse_dependencies_insert | R3-17b insert (P); accounting-aud-001.test.ts (B) | Open/deleted header, allocation, sealed reversal receipt, confirmed note, application, correct source and identity. |
| 0046:15–23 | billing_invoice_reverse_dependencies_finalize | R3-17b finalize (P); accounting-aud-001.test.ts (B) | Same independent dependencies plus draft-to-posted scope. |
| 0047:4–6 | billing_allocation_invoice_immutable | R3-17c invoice (P); accounting-aud-003.test.ts (B) | Changed invoice vs no-op; does not cover delete/reinsert (A06 open). |
| 0048:3–5 | billing_allocation_snapshot_immutable | R3-17c snapshot (P); accounting-aud-004.test.ts (B) | Changed receipt status vs no-op. |
| 0049:195–197 | billing_draft_confirm_journal_date | R3-17d draft (P); accounting-aud-002.test.ts (B) | Cairo day, journal source/type/status and confirmation scope. |
| 0050:4–17 | billing_issuance_discount_cap | R3-17e (P); accounting-aud-015.test.ts, billing-invoice-lifecycle.test.ts, accounting-review-4-settings-defaults.test.ts (B) | Exact minor-unit remainder, both roles, invalid unused cap, actor/identity, deleted setting. No test for every individual parser operand or exact setting-key selector. |
| 0051:6–8 | billing_credit_history_journal_date | R3-17d credit history (P); accounting-aud-002b-e.test.ts (B) | Correct Cairo day, missing journal/coverage, confirmed scope. |
| 0051:11–13 | billing_payment_reversal_journal_date | R3-17d reversal (P); accounting-aud-002b-e.test.ts (B) | Date and missing journal/coverage. |
| 0051:16–18 | billing_credit_application_date | R3-17d credit application (P); accounting-aud-002b-e.test.ts (B) | Date and missing journal/coverage. |
| 0051:21–23 | billing_credit_refunds_journal | R3-17d refund (P); accounting-aud-002b-e.test.ts (B) | Linked scope, exact source/header, currency and no reversal. |
| 0051:26–28 | billing_expense_void_date | R3-17d expense void (P); accounting-aud-002b-e.test.ts (B) | Correct day, missing coverage, void scope. |
| 0051:31–33 | billing_payroll_void_date | R3-17d payroll void (P); accounting-aud-002b-e.test.ts (B) | Same. |
| 0052:5–9 | billing_issued_invoice_money_immutable | R3-17f (P); accounting-a06-invoice-money.test.ts (B) | Each of subtotal, discount, total, currency, ID independently; receipt and managed scope. |
| 0052:10–13 | billing_issued_invoice_no_replace | R3-17f (P); accounting-a06-invoice-money.test.ts (B) | Receipt identity and managed scope. |
| 0053:4–6 | payment_posting_deferrals PK id; UNIQUE payment_id; UNIQUE journal_id | R3-17k payment (D) | Each duplicate independently rejected by copied DDL without trigger; ordinary insert overlap with no_replace below. |
| 0053:7 | original_date canonical CHECK | R3-17k payment (D) | Noncanonical date rejected; canonical control. |
| 0053:8 | posting_date canonical, day 01 and later month CHECK | R3-17k payment (D) | Three distinct invalid rows (see date overlap below). |
| 0053:9 | fixed late-receipt reason CHECK | R3-17k payment (D) | Wrong reason. |
| 0053:11 | created_at canonical timestamp and length CHECK | R3-17k payment (D) | Noncanonical same-length timestamp; length-only overlap probe. The length operand is DDL-text-anchored only (R3-19a), not behaviorally distinguished. |
| 0053:12 | created_by GLOB CHECK | R3-17k payment (D) | Empty user suffix. |
| 0053:14–15 | billing_payment_deferral_no_update | R3-17l (D); accounting-a19-db.test.ts (B) | No-op UPDATE on installed trigger copy. |
| 0053:16–17 | billing_payment_deferral_no_delete | R3-17l (D); accounting-a19-db.test.ts (B) | DELETE on installed trigger copy. |
| 0053:18–20 | billing_payment_deferral_no_replace | R3-17j (P), R3-17k payment (D); accounting-a19-db.test.ts (B) | ID, payment, journal branches and REPLACE. |
| 0053:21–26 | billing_payment_deferral_source | R3-17g (P); accounting-a19-db.test.ts (B) | Exact receipt/actor/journal fields, currency, reversal, Cairo original date. |
| 0053:27–32 | billing_payment_deferral_period | R3-17h (P); accounting-a19-db.test.ts (B) | Count comparison, target lock, latest lock ID, future and coverage; no test for independent 120-month upper/lower boundary in this trigger. |
| 0053:33–37 | billing_payment_deferral_lines | R3-17i (P); accounting-a19-db.test.ts (B) | Independent cash debit and receivable credit amount, currency, account/type, line count and reversal/category. No test for each join decoy independently. |
| 0053:39–42 | billing_deferred_payment_no_update | R3-17j (P); accounting-a19-db.test.ts (B) | Every immutable field separately, including amount and currency. |
| 0053:43–45 | billing_deferred_payment_no_delete | R3-17j (P); accounting-a19-db.test.ts (B) | Exact evidence, unrelated and missing controls. |
| 0053:46–48 | billing_deferred_payment_no_replace | R3-17j (P); accounting-a19-db.test.ts (B) | ID, retry key, reference and NULL reference. |
| 0054:3–5 | billing_expense_reason_allowed | R3-17m (P); accounting-a20.test.ts (B) | Status branches and NULL/cross-operation variants; no test for every allowlist literal edit. |
| 0054:6–8 | billing_payroll_reason_allowed | R3-17m (P); accounting-a20.test.ts (B) | Same. |
| 0054:9–11 | billing_ad_spend_entry_reason_allowed | R3-17m (P); accounting-a20.test.ts (B) | Base/manual/API and NULL variants; no test for every allowlist literal edit. |
| 0054:12–14 | billing_ad_spend_posting_reason_allowed | R3-17m (P); accounting-a20.test.ts (B) | Both allowed late reasons, NULL and wrong code. |
| 0055:3–6 | billing_expense_labels_allowed | R3-17o (P); accounting-p01-db.test.ts (B) | Independent payee, description, receipt binding, ID length, first character and alphabet. No test for every catalog literal. |
| 0055:10–16 | billing_expense_history_facts | R3-17n (P); accounting-p01-db.test.ts (B) | Independent category, currency, amount, expense date, metadata suppression and transition identity. No test for each history catalog literal. |
| 0056:4–11 | billing_issued_invoice_attribution_immutable | R3-17p (P); accounting-a06-invoice-attribution.test.ts (B) | Each date, receipt scope, canonical multi-hop, unrelated/intermediate/deleted target. No test for every recursive join operand. |
| 0057:3–8 | billing_expense_deferral_first_open | R3-12 M57, M59i (P/V); accounting-review-2-deferral-db.test.ts (B) | Existing first-day, calendar, month and lock probes. |
| 0057:9–14 | billing_payroll_deferral_first_open | R3-12 M57, M59i (P/V); accounting-review-2-deferral-db.test.ts (B) | Same. |
| 0057:15–20 | billing_ad_spend_deferral_first_open | R3-12 M57, M59i (P/V); accounting-review-2-deferral-db.test.ts (B) | Same plus source correlation. |
| 0058:2–4 | billing_issued_invoice_created_at_immutable | R3-12 M58 (P/V); accounting-review-2-invoice-date.test.ts (B) | Changed timestamp and receipt scope. |
| 0059:4–6 | refund_posting_deferrals PK id; UNIQUE refund_id; UNIQUE journal_id | R3-17k refund (D) | Each identity duplicate; ordinary insert overlap below. |
| 0059:7 | original_date canonical CHECK | R3-12 M59e (P); R3-17k refund (D) | Invalid normalized date. |
| 0059:8 | posting_date canonical/day/later-month CHECK | R3-12 M59e (P); R3-17k refund (D) | Separate date components. |
| 0059:9 | fixed late-refund reason CHECK | R3-12 M59e (P); R3-17k refund (D) | Wrong reason. |
| 0059:11 | canonical timestamp and length CHECK | accounting-review-3-refund-deferral-timestamp.test.ts R3-14 (D/V); R3-17k refund (D) | Engineer reported four of five edits detected; dropping length alone redundant for supported canonical values. |
| 0059:12 | created_by GLOB CHECK | R3-12 M59e (P); R3-17k refund (D) | Actor format. |
| 0059:15–16 | billing_refund_deferral_no_update | R3-12 M59h (D); accounting-review-2-legacy-refund.test.ts (B) | Unconditional UPDATE. |
| 0059:17–18 | billing_refund_deferral_no_delete | R3-12 M59h (D); accounting-review-2-legacy-refund.test.ts (B) | Unconditional DELETE. |
| 0059:19–21 | billing_refund_deferral_no_replace | R3-12 M59a (P/V); M59h and R3-17k refund (D) | Three identity branches; reported REPLACE edits detected by M59a, not M59h. |
| 0059:22–27 | billing_refund_deferral_source | R3-12 M59b (P); accounting-review-2-legacy-refund.test.ts (B) | Exact refund/journal/actor facts. |
| 0059:28–33 | billing_refund_deferral_period | R3-12 M59c (P), M57/M59i (P/V) | Count comparison specifically M57/M59i, not M59c. |
| 0059:34–38 | billing_refund_deferral_lines | R3-12 M59d/M59j (P/V) | Amount/currency/account/line checks; account_id join edit specifically M59d. |
| 0059:40–49 | billing_refund_active_journal | R3-12 M59d/M59j (P/V) | Exact active refund journal; account_id join edit specifically M59d. |
| 0061:3–8 | billing_deferred_payment_family_immutable | R3-12 M61 (P/V); accounting-review-2-family.test.ts (B) | Canonical lineage and exact deferred scope. |
| 0061:9–17 | billing_posted_legacy_invoice_family_immutable | R3-12 M61 (P/V); accounting-review-2-family.test.ts (B) | Canonical lineage and exact posted scope. |

No new explicit unique index is created by migrations 0045–0061. The four inline UNIQUE columns and two primary keys in 0053/0059 are included above. No new one-use refund approval constraint is defined in this interval; the approval/settlement rules belong to 0029/0038, which are outside the requested inventory. Existing refund tests are not evidence of a new approval constraint here.

## Overlap and scope

R3-19 adds nine named tests in [accounting-review-7-constraint-overlap.test.ts](../test/accounting-review-7-constraint-overlap.test.ts), covering the six overlap rows below. The other constraint's migration line is in each test title. These are concrete row probes, not claims of global equivalence.

| Constraint / overlap | Other constraint | Probe and conclusion |
|---|---|---|
| 0053:11 / 0059:11 length 24 | Same CHECK's canonical strftime equality | R3-17k (repository-reported, not independently verified) and R3-19a (payment/refund): copy installed DDL without the length operand, build noncanonical timestamps and a canonical control; the remaining CHECK rejects the invalid examples. The reviewer agent run relayed via the 010 account reports that removal of `length(created_at)=24` from 0053 fails R3-19a through its DDL-text anchor only, not through row behavior. For the length operand alone, both 0053:11 and the analogous 0059:11 are text-anchored, not demonstrated behavioral distinctions; the canonical strftime equality rejects the tested noncanonical values. Redundant for supported canonical timestamps, not arbitrary hypothetical SQLite formats. |
| 0053:4–6 / 0059:4–6 ordinary duplicate INSERT | 0053:18–20 billing_payment_deferral_no_replace / 0059:19–21 billing_refund_deferral_no_replace | R3-17k built duplicate rows; R3-19b (payment/refund) removes PK/UNIQUE from disposable DDL and attaches only the copied no_replace trigger. Each of the three duplicate identities must fail with the named guard error; unrelated identity passes. This is ordinary duplicate rejection overlap, not a basis for removing uniqueness or treating REPLACE as equivalent. |
| 0052 and 0056 managed invoice exclusion; 0058 managed timestamp | 0035:164–177 billing_draft_invoice_facts_guard, _2, _3 and billing_draft_invoice_no_replace | R3-19d builds a managed invoice on disposable tables with only these four installed trigger copies. Independent monetary, currency, date, ID and family edits and REPLACE reject; no-op and canonical family move pass. The managed subset overlaps; legacy protection remains independent. |
| 0045 duplicate same tuple | 0030:35 UNIQUE(source_type,source_id,posting_kind), 0030:91–93 ledger_journal_entries_no_replace | R3-19e builds same-tuple duplicate with fresh ID on copied journal DDL without 0045, then attaches original no_replace trigger and verifies ordinary INSERT and REPLACE reject with its error. Different posting kinds pass without 0045, proving the wider 0045 rule is not redundant. |
| 0053:8/27–32 and 0059:8/28–33 later month | 0053:8 / 0059:8 posting-date CHECK | R3-17k built same-month rows; R3-19c (payment/refund) builds zero/negative month-distance rows with canonical first-of-month dates and no period trigger. The later-month CHECK rejects; next month passes. Lower-bound overlap only, not a claim about upper limit, lock history or the complete period guard. |
| 0051/0053/0059 source and line predicates | 0030:108–142 ledger_journal_insert_guard, ledger_line_insert_guard, ledger_journal_finalize_guard; installed versions in 0033:35 onward | R3-19f builds actual journal headers and lines on D1: direct posted insert and non-reversal source with reversal reference reject, mismatched currency, asset category and unexpected reversal line reject, unbalanced finalization rejects. A balanced three-line journal then posts, demonstrating why generic journal guards cannot replace source-specific exact amount/count/date rules. This covers representative overlapping facts, not every source predicate or a blanket redundancy claim. |

**Coverage count (row units, not individual operands):** all 56 Constraints rows have named predicate/DDL tests, including 11 carrying prior reported source-edit evidence; that is not 56 independently verified migration-file edits. R3-17k's execution status is a repository claim, not independently verified. The engineer reported a successful R3-19 run of nine cases at the preceding fix head, and an independent review with no blocker and a matching suite count of 1754 including src and the existing xfail. At the example scope of the six overlap rows, R3-19 supplies built-row rejection probes for all six, with zero rows relying only on argument; length-only detection remains textual as described above. No blanket operand coverage or independent confirmation of R3-17k is inferred.

## R3-20 follow-up: finalize guard and line-reference review

All policies and bounds discussed here remain a **proposal by engineer and ChatGPT, unconfirmed by owner**. The reviewer agent run relayed via the 010 account reports that two edits to the installed 0033 finalize guard left the nine R3-19 cases passing. Two new named tests in [accounting-review-9-finalize-guard.test.ts](../test/accounting-review-9-finalize-guard.test.ts) address those specific gaps.

| Migration:line | Operand | New probe / limit |
|---|---|---|
| 0033:60 | Line count NOT BETWEEN 2 AND 20 | R3-20a copies the installed finalize trigger and journal table DDL to disposable tables; the copied lines table has its ordinary insert guard absent so a historical 21-line balanced journal can be built. All amounts are positive integer minor units on one side, in one currency, with valid account mappings. Finalization must reject 21 lines and accept the balanced 20-line control. The ordinary line insertion guard at 0033:46 prevents building 21 lines through the normal path; zero or one valid one-sided line also cannot satisfy the positive balanced sum at 0033:62. The 21-line probe isolates the upper finalize bound, not an ordinary reachable write or an independent lower-bound behavioral distinction. |
| 0033:57 | NEW.posting_date IS NOT OLD.posting_date | R3-20b builds an actual two-line balanced draft on the test database, attempts finalization with only the posting day changed within the same open month, and requires the original draft/date to remain intact. Finalization on the original day is the positive control. |

**Line-reference review:** R3-20 rechecked all 56 existing Constraints table rows against the 17 actual migration files 0045–0061 at the preceding branch head. Trigger start/end lines and the referenced table CHECK/PK/UNIQUE declarations match. Checked: 56; corrected references: 0; changed reference list: none. This is a source-reference check, not a rerun of the older tests or their variants. The two new 0033 operands are outside the 56-row inventory. The expected suite count is 1756 (1754 + 2); execution of these new cases and the two source edits remains for engineer verification.

The DDL copies retain CHECK/PK/UNIQUE expressions and remove only foreign-key references to keep synthetic parent facts out of business tables. Copied triggers are attached only to disposable tables; no installed business trigger is dropped. R3-19b additionally removes PK/UNIQUE explicitly on its copies, and R3-19d uses minimal synthetic invoice tables. R3-19f uses the actual installed journal guards. These tests do not claim parent FK coverage. Actual historical integrity, A06 append-only decision and B3f integration remain separate.

## Nonunique indexes and views (not CHECK/trigger/unique constraints)

- 0049:5–153 calendar view: accounting-aud-002.test.ts checks interval boundaries, out-of-range dates and independently pinned DST. 0049 invoice/payment/refund reconciliation views: behavior coverage in that file; payment/refund issue definitions subsequently replaced in 0053/0059/0060.
- 0053:50–55 payment posting-date evidence view: accounting-a19-db.test.ts and accounting-a19-integration.test.ts (B). **No test** identified here for independent edits to every historical evidence selector; follow-up after the higher priority write predicates. 0053:57–70 superseded by 0060.
- 0059:14 ordinary lock-action index, not a uniqueness constraint. No test for its plan; no semantic result change expected. 0059:50–70 refund posting-date/issue views: R3-12 M59g/M59f. 
- 0060:3–4 nonunique expression index: accounting-review-3-allocation-audit-index.test.ts (R3-13 line 10) and accounting-review-3-allocation-audit-exists-index.test.ts (R3-15 lines 8/12) check SEARCH of the bound selectors; engineer reported the edits and passes at the prior heads. No full-view CPU claim. 0060:5–30 audit/payment issue views: R3-12 M60a/b/c.

Remaining operand-level "no test" entries above are intentional open coverage items, not an assertion that they are unnecessary. Priority for the next batch, if needed: independent 0053 period limits, 0053 posting-date historical evidence and 0050 parser/source selector variants, then the catalog literals and join decoys. No production approval or migration change.

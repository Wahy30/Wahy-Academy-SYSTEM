# Accounting runbook — admin and Claude Code

**Pilot reference: 91fcae8 (pilot/accounting-1), 27 November 2026. Not a live accounting system or production approval. Money logic reviewed by ChatGPT only, not an independent human review.** Use fictional staging data only. [OWNER-DECISIONS.md](OWNER-DECISIONS.md) is the sole owner policy/approved-value register; [INTEGRATION-HANDOFF.md](INTEGRATION-HANDOFF.md) tracks implementation. All policy defaults below are unconfirmed, owner to confirm. No production data, activation, paid service, merge or deployment is authorized by this document.

## 1. Daily work and who can do it

The accounting ledger records posted debits and credits in integer cents or piastres. USD and EGP are separate. A payment receipt and its ledger journal are different records; a successful legacy payment does not prove its journal has posted. A draft is not an expense, payroll liability or recognized invoice. Read the document state, the posting date, the journal and reconciliation together.

- Admin: review documents, record approved receipts, confirm invoices/expenses/payroll through the existing services, record actual settlements, review reports and reconciliation. Sales submits payment requests, not direct receipts; a different authorized human owner/admin decides the request. No ordinary service token may record/confirm money. Use the real authenticated actor and their authorized scope.
- Owner: same financial work plus account/category/source configuration and explicit period close/reopen. Do not give admin owner permissions to overcome a conflict. The finance role, complete HTTP projections and dedicated permission matrix are still integration work.
- For each business document check currency, amount, true business date, current version and required reasons before confirming. Use the same UUID on a retry of an operation that supports idempotency; do not invent another UUID because a response timed out. Read current state first after a conflict. Draft invoice creation is not UUID-idempotent; confirmation uses its draft receipt.
- Each day compare receipt/settlement evidence to document facts and actual posted journals, investigate reconciliation issues, and review balances separately by currency. The ledger does not reconcile actual bank accounts or execute transfers. A missing journal is not a request to collect/pay again.
- This branch exposes legacy billing invoice/payment/request/rejection-reason routes, but not the new accounting lifecycle/catalog/report routes. The steps below name implemented internal service functions for Claude Code or an authorized fictional staging harness; they are not instructions to use a live screen or to write SQL directly. See `src/modules/billing/module.ts`.

## 2. Source types and enabling them

All 12 seeded source flags are off (0031 and 0042). Owner-only `ledger-catalog.ts:setFinancialSourceActive(ctx,{source_type,active,expected_updated_at})` checks the current version/timestamp and records an audit. `registerFinancialSource` creates a new inactive code, not a posting adapter. Use `createLedgerAccount`, `updateLedgerAccount`, `createFinancialCategory`, `reviseFinancialCategory` for owner catalog changes; do not rewrite historical category versions. Before activation, obtain A05 approval, reviewed mappings and staged reconciliation. A new active flag does not automatically migrate historical data, enable a payment gateway, approve a policy or grant permission.

| Source | What the flag permits; current entry point |
|---|---|
| invoice | Legacy invoice-issued adapter/backfill; managed draft confirmation posts issuance in the same transaction. Dr receivable (net), Dr discount, Cr tuition (gross). `confirmInvoiceDraft`, `backfillLedgerSource`. |
| payment | Legacy payment-recorded adapter/backfill posts Dr cash, Cr receivable; receipt/request-confirm paths can commit before posting. `record`, `backfillLedgerSource`. |
| refund | Legacy refund adapter/backfill posts Dr returns, Cr cash; linked refund posts Dr family credit, Cr cash. Separate `finance.refunds_enabled` gate controls refund approval/recording. `createRefundApproval`, `recordRefund`. |
| credit_note | Confirmed note reduces receivable first, creates family credit only for surplus. `createCreditNote`, `confirmCreditNote`. |
| credit_application | Apply a specific available credit lot to one eligible invoice, same family/currency. Dr family credit, Cr receivable. `applyCredit` (see credit-applications.ts for exact input). |
| payment_reversal | Full sealed payment correction: cash_correction or to_credit. `reversePayment`. |
| ad_spend | Post nonzero immutable signed entry, Dr expense/Cr expense payable (opposite for reduction); `backfillAdSpend`, `postDeferredAdSpend`. Zero requires no journal. Ingest/entry are separate from posting. |
| expense | Confirm actual expense, Dr expense/Cr expense payable. `confirmExpense`. |
| expense_payment | Partial/full settlement Dr expense payable/Cr cash. `recordExpensePayment`. |
| payroll_accrual | Confirm manually entered teacher pay for service period, Dr expense/Cr salary payable. `confirmPayroll`. |
| payroll_payment | Partial/full salary settlement Dr salary payable/Cr cash. `recordPayrollPayment`. |
| journal_reversal | Exact historical inverse for sanctioned unpaid invoice/expense/payroll voids. Use document lifecycle services, not the generic `postJournal` or `reverseJournal` as an operational repair tool. |

Legacy invoice/payment/refund event handlers skip when their source is disabled; an event may be marked done without a journal. Turning a flag on later does not re-run it. Reconciliation still includes historical and disabled-source documents. Explicitly review and backfill eligible missing legacy documents one at a time; do not clear event history. New documents that require synchronous posting fail when their posting source is disabled. Disablement does not erase existing journals or liabilities. See `ledger-legacy.ts`, `ledger-posting.ts`, `ledger-catalog.ts`, `ledger-reconciliation.ts`.

## 3. Close a period safely

1. Review the period's documents, external receipt evidence and posted reports in each currency. Period is a Cairo calendar month, locked across currencies.
2. Admin/owner calls `readPeriodCloseChecklist(ctx,{period,limit,after})`. It returns state/version, global counts by reconciliation view, paged issue IDs, draft journal count and first 100 draft IDs. `reconcileLedger(ctx,{limit,after})` is the detail list (1–100 per page, live cursor). Review from the start after any change. A draft business document does not equal a draft journal.
3. Every registered issue view must be empty and no draft journal may remain anywhere, not just in the selected period. Counts are issue rows, not unique documents; one document can have several issues. The checklist is advisory, not a reservation. Review section 4 for recovery; do not suppress issues or fabricate balancing entries.
4. Only owner calls `changePeriodLock(ctx,{period,action:'close',expected_version,expected_locked})` with current state from `readPeriodState`/checklist. Service and DB close guards recheck issues/drafts at commit. On stale version or new issue refresh and resolve. A19 now stages active-source receipt and journal atomically; disabled sources can still create missing journals and require authorized review/backfill. See A19.
5. Reopening is a separate owner-only audited `changePeriodLock` action with current version/state. Only after an approved accounting procedure; no automatic reopen or secret bypass. Raw baseline locks are internal legacy/test facts, not an alternate close API. Re-run reconciliation and reports before another close.

## 4. Read reconciliation issues and choose the safe action

The following are the 11 views registered by `ledger-reconciliation.ts` (definitions in migrations 0032–0044). They detect specific consistency failures, not all possible accounting errors. Do not interpret an empty result as bank reconciliation or independent financial approval.

| View | What it detects | Safe response |
|---|---|---|
| ledger_legacy_issues | Invalid invoice/payment/refund or allocation facts; missing expected journal, amount/date/mapping mismatch, duplicate/orphan/unsupported posting or draft journal. | Inspect original document, allocations, exact journal and date; only an eligible missing legacy posting is backfillable. Escalate drift, duplicates and unknown drafts to engineer/accountant; no general repair API. |
| ledger_credit_note_issues | Invalid credit entry tied to note, confirmed note missing posted journal or mismatched journal identity/currency/kind. | Check note state and credit origin, exact confirm replay if applicable; no standalone credit-note backfill. Do not issue a second note. |
| ledger_payment_reversal_issues | Missing final reversal seal, missing posted journal or mismatch. | Check original payment, inverse allocations, credit origin and seal; exact replay only if a complete valid reversal exists. Incomplete state needs reviewed investigation. |
| ledger_credit_application_issues | Missing/mismatched negative lot entry, journal missing or mismatched. | Trace origin and invoice, exact replay where valid; no manual credit adjustment or duplicate application. |
| ledger_credit_ledger_issues | Reversal/application/refund credit entry not backed by matching source facts. | Trace origin/consumption and reconcile source; escalate inconsistent credit, never delete lot history. Credit note-origin checks also appear in note view. |
| ledger_ad_spend_issues | Nonzero entry lacks posting receipt or linked journal facts do not match receipt. | Check normalized source/day/currency and mapping; backfill missing valid entry in open period or explicit deferral as below. Escalate mismatch. |
| ledger_ad_spend_observation_issues | First absolute observation or nonzero delta has no matching entry. | Check original observation and accepted immutable entry. Do not ingest a changed amount using the same UUID or manufacture a new delta; escalate broken chain. |
| ledger_expense_issues | Missing initial draft history, confirmed/voided journal missing or wrong source/date/category/void relationship, including unsanctioned reversal. | Check state/history and exact service replay; legitimate unpaid correction uses voidExpense. Broken history or unsanctioned reversal requires reviewed repair; no generic backfill. |
| ledger_expense_payment_issues | Payment lacks eligible confirmed unvoided expense, missing or mismatched payment journal. | Check real settlement, date, currency and outstanding. Exact valid receipt replay only; paid-expense corrections not built. |
| ledger_payroll_accrual_issues | Missing initial history, confirmed/voided journal missing or inconsistent, including unsanctioned reversal. | Check teacher/service period, state, posting and receipt; use voidPayroll only for eligible unpaid correction. Escalate broken history. |
| ledger_payroll_payment_issues | Payment lacks eligible confirmed unvoided payroll, missing or mismatched settlement journal. | Check settlement evidence and liability; exact replay if valid. No paid-payroll reversal service. |

Issue words: `missing` = expected journal/receipt absent; `invalid_source` = source/required relationship invalid or incomplete; `amount_mismatch` = expected journal facts do not match (not only amount); `duplicate` = multiple posted journals for a source; `orphan` = journal has no required source/receipt; `unposted_draft` = unfinished journal; `unsupported_source` = posting outside recognized source/void rules. Never "fix" a mismatch by changing the old amount or creating an unrelated journal. Check related views and re-run from the start.

### Recovery playbook

- **Legacy payment dated in closed period (SIM-FIN-009 / A19):** active payment sources now atomically record actual paid_at/created_at, allocations, invoice status, journal and deferral evidence at the first eligible open Cairo month. Disabled sources remain disabled; eligible historical missing journals require authorized admin/owner backfill, not an event-handler deferral. No eligible month fails closed; do not change paid_at, collect again or reopen automatically. A19 remains unconfirmed by owner and requires accountant review before production.
- **Missing legacy journal:** enable the specific source only after approval; owner/admin `backfillLedgerSource(ctx,{source_type,source_id})` for invoice/payment/refund. Valid authoritative source, no conflicting issues, current mapping and open posting date required; for a closed receipt date A19 allows only authorized next-open-month deferral with immutable evidence. Exact existing posting replays; retry same source, no new receipt. Unsupported/ambiguous historical refund or wrong existing posting requires review, not backfill. For missing nonlegacy journal follow its source service, not this generic legacy adapter.
- **Ad spend restatement:** `ingestAdSpend` records normalized absolute observations with stable UUID/time; a newer changed value creates the signed delta, same amount only advances watermark, stale/duplicate replay does not create spend. `enterManualAdSpend` creates permitted base or explicit signed adjustment with required adjustment reason; never sum old Meta spend with new entries. `backfillAdSpend(ctx,entry_id)` posts valid missing nonzero entry in open source period. For closed source day use `postDeferredAdSpend(ctx,{entry_id,reason_code})` explicitly. Original spend day and signed amount remain. No automatic settlement of ad payable.
- **Expense void:** `createExpense`, `reviseExpense`, `cancelExpense` before confirmation; `confirmExpense` with expected version and null or explicit deferral reason. `recordExpensePayment` for actual same-currency payment no earlier than recognition and not future/locked, capped at outstanding. `voidExpense(ctx,{expense_id,expected_version,reason_code})` only confirmed with no payments ever; exact inverse on current open Cairo day even if original month closed; journal_reversal must be enabled. Paid expense correction/refund not built. Draft cancellation is not a reversal.
- **Payroll void:** same lifecycle via `createPayroll`, `revisePayroll`, `cancelPayroll`, `confirmPayroll`, `recordPayrollPayment`, `voidPayroll(ctx,{payroll_id,expected_version,reason_code})`. Manual amount only, confirmed nonvoid periods for same teacher cannot overlap even across currencies. Inactive nondeleted teacher eligible; deleted teacher cannot get new confirmation. Only unpaid confirmed payroll can be voided, current open day, exact inverse and source enabled. No paid-payroll correction or automatic wage calculation.
- **Credit note:** screen «المتأخرات والتصحيحات» → «إشعار دائن على فاتورة»; routes (gate C) `GET /billing/invoices/:id/credit`, `POST /billing/credit-notes`, `POST /billing/credit-notes/:id/confirm|cancel`, `GET /billing/families/:id/credit?currency=` (lots with their note's invoice, for a linked refund). `createCreditNote` (UUID), `cancelCreditNote` before confirmation, `confirmCreditNote` on eligible managed confirmed invoice. Reduce unpaid debt before creating surplus credit, cap cumulative notes at original total, require reconciled cash for surplus. `readFamilyCredit` and `readInvoiceCredit` to review; application is a separate authorized lot-specific operation. No arbitrary credit addition or reversal of confirmed note. Actual refund requires existing distinct human approval and execution gate, original allocation, and for managed invoice a valid note-origin credit lot; not a second reduction of revenue.
- **Payment reversal:** `reversePayment` for a fully allocated reconciled payment on managed invoices only, all allocations at once; actual original journal posting period and current Cairo correction month open, no incompatible refund/note/application dependencies. Deferred payments reverse on the current Cairo day, not the original paid_at date or deferred posting date; exact replay keeps the committed reversal date. cash_correction means erroneous cash receipt (not a bank transfer); to_credit means actual money retained but unallocated. Inspect `readPaymentReversal` and affected invoice/credit balances. Exact retry uses same business facts; do not reverse a reversal or refund a reversed payment. Reversal-origin refund is not built.
- **Invoice correction:** managed confirmed invoice can be voided/returned/reissued only through invoice-lifecycle.ts after checking unpaid/open status, reconciliation, original/current open periods and every historical payment allocation either absent or covered by sealed reversal. Credit/dependent documents must be respected. A draft revision creates a new snapshot, not an edit. Legacy invoice adoption/correction is not built. Do not call generic reversal to bypass document lifecycle.

For ad spend, expense recognition, payroll recognition and authorized A19 payment receipt deferral, `ledger-deferral.ts:deferralDay` selects the first day of the first subsequent open month that has already begun, bounded to 120 months, with commit-time lock checks. An explicit reason and original source date are preserved. If none exists, leave pending; do not shift automatically. Expense/payroll cash settlement is not deferrable through this helper. A19 receipt deferral uses fixed closed_period_late_receipt and keeps original evidence; no automatic reopening.

## 5. Never do this

- Do not edit/delete/replace posted journal rows, posted amounts, currency or immutable history; corrections are new facts. Canonical family merge may change approved family references/updated_at and authorized derived invoice settlement status may change; this is not permission to rewrite financial facts. Legacy-wide raw immutability still has gaps (BILL-IMM-03/A06); don't rely on them being protected.
- Never disable a DB guard, manipulate a close flag, change a source date to get past a lock, mark an event done by hand, delete a missing journal/draft, or grant yourself another role. No generic journal API for operational repairs. postJournal and reverseJournal are internal service-only primitives, never route targets: exposing them would bypass stagePaymentLedger and the payment-specific reversal/settlement lifecycle.
- No cross-currency sums, floats, silent FX, fabricated payments/refunds, or duplicate cash/expense recognition. A partial payment changes settlement, not a second expense or tuition charge.
- No actual bank details, card information, personal notes, names or secrets in financial reasons, category labels or expense operational labels. Expense payee/description must be nonpersonal; validation is syntax, not PII detection. No expense text in AI/unapproved exports/logs. Teacher erasure and family/financial retention require approved procedures.

## 6. Reports and drill-down

`readLedgerReport(ctx,{kind,period_start,period_end,currency,limit,after})` (human owner/admin) uses posted journal lines, inclusive actual Cairo posting dates, explicit USD or EGP; not current invoice state or legacy cash revenue report.

| Kind | Read it as |
|---|---|
| trial_balance | Debit/credit movements per account for the selected period; both sides equal across whole selection. |
| income_statement | Revenue less expense; discounts/returns reduce revenue; payments and settlements do not recognize income/expense again. Category/version and effective source identify movements. |
| cash_movements | Gross cash/bank/gateway inflow, outflow and net; includes internal transfers, not a formal cash-flow statement. |
| balances | Cumulative control account balances through period_end; period_start must be null. Receivable, family credit, expense payable, salary payable; not individual historical invoice aging. |
| source_totals | Group by effective original source, including reversals attributed to original type on actual posting day. |

Debit balance = debit minus credit. Normal balance follows normal side: assets, expenses, contra-revenue debit; liabilities, equity, revenue credit. Positive means normal side; negative opposite; zero is zero. Source totals have no account side and use debit balance. Full-selection totals do not change with row pagination (1–100 rows, live cursor). Hard 500 posted lines per selection; narrower period where possible, otherwise stop and request reviewed scalable reporting; no silent partial totals. Balances as-of may require a new scalable read rather than arbitrary start dates.

Select contributing `journal_ids`/line references from a report row and call `readLedgerJournal(ctx,journal_id)` to see posted journal, exact lines/account and historical category version, original journal for reversal, and allowlisted source document/history/related references. Max 20 lines, 500 history and 500 related records. No free-text expense labels, receipt tokens, family/teacher identity or secret hashes in this report projection. Missing source is marked unavailable, not proof of validity; source metadata may be current, while amounts come from historical postings. For authorized detail use source-specific reads (readExpense/readPayroll/readInvoiceDraft/readCreditNote/readPaymentReversal/readAdSpendDay) rather than adding raw fields to report outputs. Expense detail contains restricted operational labels; keep access confined. Expense/payroll period reports have separate recognition and settlement, bounded 500 movements; no broad unlimited exports. Journal drill-down is not a bank receipt or approval record.

## 7. Existing settings (pilot defaults, unconfirmed)

Values here describe code, not owner decisions or live DB values. See B04/B06/B07/B12–B17/B19/B21/OWN-M03 in OWNER-DECISIONS.md. Central registry values are validated integers with fallback to declared defaults for missing/deleted/invalid raw values; service-local values below have their own checks. No general accounting settings write API exists for these local keys.

| Key | Default / limit |
|---|---|
| finance.overdue_grace_days | 7, 0–30; advisory Cairo calendar overdue planner. |
| finance.future_skew_minutes | 5, 0–5; hard ceiling. |
| finance.backdate_days_sales | 7 elapsed days, 0–30; non-human-owner/admin request creators; exact replay exempt. |
| finance.max_allocations | 10, 1–50; permanent UUID receipt replay. |
| payment.request_reminder_hours | 24, 1–168. |
| payment.request_escalation_days | 3, 1–30. |
| payment.request_late_review_days | 7, 1–90; strict timer ordering, advisory only. |
| finance.invoice_discount_cap_bps | 2000 = 20% standard/admin cap, integer 0–10000. |
| finance.invoice_discount_owner_cap_bps | 10000 = 100% when absent, same bounds; positive invoice total still required. Both discount caps reject invalid live values. |
| finance.credit_note_reason_codes | correction, service_cancelled, other; validated list, invalid live value rejects. |
| finance.refunds_enabled | false/off unless exact JSON true on nondeleted setting; separate refund source flag for posting. |
| finance.ad_spend_category_code | ads; must be current active expense mapping; invalid live value rejects. |

Other operational/notification settings are in src/config/registry.ts and the owner register; not accounting controls. Refund reason codes duplicate_payment/service_cancelled/other are fixed pilot codes, not a managed setting. Expense/payroll and ad-spend deferral reasons use explicit validated code; no approved reason catalog for those actions. Financial categories/account/source flags are catalog data, not generic settings. Chart, cash account, rates, actual prices, discounts and fiscal policies need approval. No actual FX calculation, rate or salary formula is implied by seed.

## 8. Not built yet / when to escalate

- Dedicated E/F/H accounting HTTP routes, permissions, finance/category screens, own-teacher payslip projection, scalable reports, approval-backed settings UI; Claude Code worklist in handoff. Existing services are not permission to call them from the browser.
- Durable overdue/review staff task wiring; scheduled accounting monitoring and alerts not wired; no automatic close, deferral or posting from a new cron.
- Live bank/gateway/Meta integrations, actual settlement accounts and bank reconciliation; no actual transfers, gateway token money writes or auto-confirm. No ad payable settlement path.
- Late legacy receipt decision A19, full legacy raw immutability A06, legacy adoption, paid expense/payroll correction, reversal-origin refunds, final teacher/child privacy/retention, accounting/legal sign-off. Missing or corrupt documents outside the supported paths have no safe generic repair service.
- This is a static code-grounded operating guide. No live workflow was exercised; exact UI route names, operational escalation SLA, accounting/legal validity, actual D1 production capacity and real settings are unverified. Obtain owner approval and independent human accountant/lawyer review before real use.

## 9. FX legacy inventory (audit t30 M4)

New conversions and ratio calculations never select an out-of-direction-bounds rate (fail closed at selection). Before relying on that, inventory rows that predate the 0105/0120 guards on each environment (staging first, then production at go-live):

```sql
SELECT from_currency, to_currency, COUNT(*) AS rows_total,
  SUM(CASE WHEN (from_currency='USD' AND to_currency='EGP' AND (rate_scaled<5000000 OR rate_scaled>500000000))
        OR (from_currency='EGP' AND to_currency='USD' AND (rate_scaled<2000 OR rate_scaled>200000)) THEN 1 ELSE 0 END) AS out_of_bounds
FROM exchange_rates WHERE status<>'held' GROUP BY 1,2;
```

- `out_of_bounds = 0`: item closed, documented. Nothing else to do — selection already fails closed.
- `out_of_bounds > 0`: record a reviewed replacement manual rate for the affected direction/day range (owner, confirm_large_change flow); the bad rows stay in place untouched (immutable history) and are simply never selected.
- Historical journals keep their original stored reference; replay is unaffected either way.

Technical reference: src/modules/billing/{ledger-common,ledger-catalog,ledger-posting,ledger-legacy,ledger-reconciliation,ledger-periods,ledger-close-checklist,ledger-deferral,ledger-reports,invoice-drafts,invoice-lifecycle,credit-notes,credit-applications,payment-reversals,refunds,ad-spend,ad-spend-ledger,expenses,expense-ledger,payroll,payroll-ledger,service,requests}.ts; src/config/registry.ts; migrations/0030–0044. Policy references use the current owner register IDs; do not treat this snapshot as another approval register.

## 10. Reopening a pending Meta removal that hit the give-up cap
A row in `meta_pending_removals` stops retrying after 3 attempts: `completed_at` is set and one owner alert is raised (dedupe key `meta_pending_remove_gave_up:<pendingId>`). The alert means the removal was NOT confirmed by Meta. After the owner fixes the cause (token, audience id, Meta outage), reopen it on staging/production only with a deliberate approved D1 statement: set `completed_at = NULL` and `attempts = 0` for that single row id, then run the meta job once and confirm `completed_at` is set with a real acknowledgement. Do not reopen in bulk and do not delete the row.

Notes on reopening: a reopened row that fails again raises no new owner alert (same dedupe key `meta_pending_remove_gave_up:<pendingId>`), so watch its `last_error` and `attempts` directly. A row given up as failed and later removed through the ledger path stays recorded as failed in `last_error` (report drift only, the removal itself is real). Migration 0123 closes (does not delete) duplicate open rows from before the unique index, keeping the oldest, with `last_error = 'deduped_by_0123'`.

Marketing revenue and ads reports: `paying_families` is counted per currency row, so a family that paid in both USD and EGP appears in each currency's count. Never add the two counts or the two net amounts. A payment with a posted `cash_correction` is excluded from revenue and from paying-family counts in payment-facts, marketing-revenue and the ads report through one shared predicate (`reports/cash-corrected.ts`). `to_credit` keeps the cash and is not excluded. A cash correction always reverses the full receipt, one per receipt, and a receipt with a refund cannot be reversed (and the reverse), so a refund never lands on an excluded receipt.

Note on the shared cash-corrected predicate: the original-journal lookup is a scalar subquery (`LIMIT`-less, first row). A receipt with two `record` journals would return one of them silently. payment-facts is protected by its `COUNT=1` check on the original journal; marketing-revenue and the ads report rely on the one-record-journal-per-receipt invariant. If that invariant is ever relaxed, add the same COUNT guard there.

Legacy suppression hashes (audit-29 medium 6): rows written before the canonical email normalization (Gmail dots and plus tags removed) carry the old hash of the exact spelling. For live flagged cards, `backfillOptOutSuppression` writes the canonical hash from the stored value, so those are covered after the backfill runs. For an erased card whose only record is the old hash of a spelling like `a.b+tag@gmail.com`, the alias `ab@gmail.com` cannot be reconstructed from the hash. Lookups check both the canonical and the legacy hash of the incoming spelling, so the same spelling is still caught. The residual gap is the different-alias case for erased legacy-only rows. Open owner question: accept it, or block Gmail-family imports that match no identity until the owner reviews them. Default kept: accept and document.

Verifying the opt-out backfill ran: the backfill is a manual owner/admin call (`POST /families/backfill-opt-out-suppression`) and is never assumed. After running it, check for a `families.optOutSuppressionBackfilled` row in `events` (`SELECT at, payload_json FROM events WHERE name='families.optOutSuppressionBackfilled' ORDER BY at DESC LIMIT 1`). The payload carries `families`, `rows`, `skipped`, `unrecoverableAnonymized` and `unhashable` counts. No such row means the backfill has not run and legacy-flagged cards are not yet covered.
Decision 14 (open): a non-blocking log of Gmail imports that match no identity, for periodic review. Not implemented. Blocking such imports is not recommended because it would stop every new parent import.

Merge chains: a merge asserts that both cards are live and canonical (not already merged), so a card is never merged into a card that is itself merged. The chain CTEs use UNION (not UNION ALL) as a cycle safeguard. The system is single-tenant (one academy), so there is no cross-tenant case for these lookups.

AI budget: migration 0124 is not needed now. Chat jobs run one at a time, so the daily limit is checked before each job and a parallel overrun cannot happen. Revisit only if the job runner becomes parallel: the worst overrun would then be (parallelism - 1) times the cost of one chat, a soft cap. Charging policy: the routing and answer charges are applied only when the chat finishes ready, so a question that ends failed with no reply is not charged.

Meta privacy removals (migration 0124): a pending removal has a status. pending is drained; retry_exhausted means 3 attempts failed with no Meta confirmation, the row stays open with its hashes kept and is never drained again on its own; confirmed_removed is set only after Meta acknowledges the exact count. An exhausted row raises one owner alert (one per row, or one summary alert per hour when more than 5 exhaust together) naming the audience, last error and a short member id. Alerts are never auto-resolved. Recovery: after fixing the connection, the owner presses retry failed in the Meta settings (POST /meta/capi/retry), which re-arms every retry_exhausted row. Migration 0124 (needs a fresh GO like 0118-0123) reclassifies rows that older code closed by exhaustion as retry_exhausted. The AI budget migration number is now 0125 if it is ever needed. Sync and removal never overlap because jobs run one at a time; revisit if the runner becomes parallel.

Marketing revenue and later cash corrections: marketing revenue is computed live, so a cash correction made after a report was read changes that period's figure afterwards. Kept as is (decision: stay as-is, reversible). Read the correction log when comparing an old export with a new one.

Assistant chat history and permissions: only history rows written by the approved local path (names masked, scrubbed, version marker v=1) go to the model; old or unmarked rows are skipped. Clearing a chat redacts the question and removes the answer and safe history. The chat's role is read from the user row when the job runs, so a role change takes effect on the next question; the account-active check is repeated when the answer is written. The removal alert list is built in memory before the guarded update (sequential jobs make this safe); revisit if the runner becomes parallel. A late finish of a superseded sync updates zero rows because the run update requires status running.

First deploy of the versioned chat history (part 52): chat history written before the v=1 marker is intentionally not sent to the model, so the first questions after deploy start without earlier context. This is by design (privacy over continuity).

Suppression pepper (part 56): the Worker secret SUPPRESSION_PEPPER (base64, 32 random bytes) switches new suppression hashes to HMAC-SHA256. Lookups always also match old plain hashes. Before setting it on any environment the owner must keep an offline backup of the value: losing it means keyed rows stop matching and the suppression list is effectively lost. Rotation is not supported yet (one key). Never put the value in chat or the repo.

Pepper rollout check (part 56): an invalid SUPPRESSION_PEPPER makes every request and cron run fail (5xx) on purpose. After setting it on staging, watch 5xx immediately and keep the rollback ready (delete the secret, or put back the previous value) so the Worker returns to plain hashes.

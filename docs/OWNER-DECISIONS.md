# Owner decisions before production — Wahy Academy

**Delegation attribution — unverified:** the retained wording `delegated by Ahmed, the user` is an unverified attribution, not evidence of a historical delegation, legal ownership, authorization or owner approval. Review evidence is separate and scoped to the actual run/review and SHA, or explicitly unknown SHA.

Proposal-label delta from `pilot/docs-label-unify-2` (`b2bc4725f652ba3cda7a92e5e0c746298fa1e431`), reconciled on the current documentation line: the label does not imply a review; record review evidence only where it exists, with the reviewed part/scope and exact SHA (or explicitly unknown SHA). Historical verdicts, pending/unverified attribution, owner decisions and newer evidence are preserved; no Git merge or runtime change.

**UNAPPROVED DRAFT — decision register for legal-owner confirmation, maintained for المستخدم (ملكيته القانونية غير مثبتة). All entries below: unconfirmed, owner to confirm.**

Baseline: pilot/accounting-1 at d024e81329b82d301697a0025d028ada7c3049a9. This is a decision checklist, not a new policy, approval, implementation, deployment or independent review. It covers the open commercial, financial, privacy, security and operational choices documented in the sources, including provisional pilot defaults and later-phase gates. **Money logic reviewed by ChatGPT only, not an independent human review.** No real data or paid service is authorized.

**Authority (2026-11-27):** This is the sole source of owner decisions and approved values; DECISIONS.md is the historical log and INTEGRATION-HANDOFF.md is implementation tracking only. New owner decisions and explicit approvals belong here.

**ID legend:** B = billing, A = accounting, P = privacy/security/legal, OWN-M = advertising/integration owner decisions (formerly M01–M09), O = operations, N = notifications/AI; Q = historical question, CRM-STAGE-02 and BILL-IMM-03 = historical technical tasks (formerly M-02 and M-03 respectively), M1–M6 = messaging evidence sources, E-F-H/SIM-FIN = implementation/findings, not decision IDs.

## Top 15 decisions to confirm first

**Owner review priority — 27 November 2026.** All recommendations below are unconfirmed. Start with the highest money/legal risks; this is a navigation aid, not a replacement for the full register or a production approval.

| # | Decision | Recommendation | Why it matters |
|---|---|---|---|
| 1 | [A18 — Production approval](#decision-a18) | Require independent accountant and lawyer review, plus verified testing and reconciliation. | Passing tests cannot establish legal or accounting correctness. |
| 2 | [P11 — Children's data and privacy law](#decision-p11) | Have qualified counsel approve notices, consent, retention, transfers and providers before real data. | Protects children and families and reduces legal exposure. |
| 3 | [P06 — Who can access or move money](#decision-p06) | Keep human owner/admin approval, least-privilege access and no ordinary token money writes. | Prevents unauthorized transactions and financial disclosure. |
| 4 | [A06 — Protect recorded money](#decision-a06) | Finish the financial immutability guards; use new correction records, not edits or deletions. | Preserves the audit trail and historical balances. |
| 5 | [A19 — Receipts dated in closed months](#decision-a19) | Prefer recording the real receipt and explicitly deferring its journal to the next open period, subject to accountant approval. | Cash must not disappear; closed accounts must remain protected. |
| 6 | [A07 — Closing and reopening periods](#decision-a07) | Keep owner-only audited actions and block closing while reconciliation issues remain. | Prevents incomplete or silently altered financial statements. |
| 7 | [A05 — Switching on ledger posting](#decision-a05) | Keep sources disabled until independently reviewed, reconciled in staging and individually approved. | Avoids activating incomplete financial paths. |
| 8 | [A02 — When tuition becomes revenue](#decision-a02) | Ask the accountant to approve recognition timing; keep cash and accrual reports separate. | Changes reported profit and the period to which income belongs. |
| 9 | [B19 — Refund authority and proof](#decision-b19) | Keep refunds disabled until separate human approval, reason, expiry and settlement evidence are agreed. | Prevents duplicate or unauthorized refunds. |
| 10 | [P08 — Family deletion and financial retention](#decision-p08) | Keep erasure protections; have counsel and accountant define lawful retention and corrections. | Balances privacy rights against required financial records. |
| 11 | [P03 — Teacher and payroll data retention](#decision-p03) | Approve a lawful erasure or pseudonymization process, including audit and backups. | Teacher identities can remain in financial references. |
| 12 | [P01 — Expense descriptions and payees](#decision-p01) | Use controlled nonpersonal labels and restrict reads; resolve accidental personal-data handling before real entries. | Personal information could become permanently embedded in history. |
| 13 | [B01 — Actual package prices](#decision-b01) | Confirm the real prices with approver and date; never use fictional staging prices in production. | Prevents families being charged the wrong amount. |
| 14 | [B03 — Billing cycle and due dates](#decision-b03) | Keep explicit manual invoices until the cycle, coverage and due-date policy are agreed. | Determines what families owe and when. |
| 15 | [A13 — Teacher pay model](#decision-a13) | Keep approved manual amounts until the owner confirms rates, periods and calculation rules. | Prevents incorrect salaries and liabilities. |

Confirm or replace each recommendation in its detailed entry and record the approval, scope and evidence in the sign-off record. All other decisions remain open where applicable.

## How to use this list

- Start with critical money and legal/privacy decisions. Approve each exact value and scope, or write a replacement. Recommendations are proposed choices, not facts or owner decisions; risk ratings are editorial priorities (Critical = production blocker/major money or privacy exposure; High = significant control or business risk; Medium = workflow/report impact; Low = presentation).
- "Today" means the documented pilot default, not a reading of a live database. A missing setting uses the described default only where implemented. Planned settings, routes and approvals are explicitly identified; do not treat a design or test as a live feature.
- Record decision ID, approved value/scope, environment, approving owner, date and evidence in the reviewed approval workflow. Preserve existing decision IDs in the source register; the B/A/P/OWN-M/O/N IDs below are decision-register aliases. Entries marked approval not required in the original register are included for visibility of provisional defaults, not promoted to mandatory sign-off. Later-phase items block that feature, not unrelated safe work.
- **Do not change security invariants as preferences.** Integer minor units, explicit currency, no silent FX, permanent payment idempotency, no secrets/card data in code or records, outbox/audit integrity, permissions and table ownership remain required. An alternative that changes an invariant needs a separate reviewed architecture/security decision. No production approval is implied by this file.

### Source guide (technical references only)

D = [DECISIONS.md](DECISIONS.md); H = [INTEGRATION-HANDOFF.md](INTEGRATION-HANDOFF.md); T = [TASKS.md](../TASKS.md); C = [CLAUDE.md](../CLAUDE.md) (C14.n refers to its section 14 question n); R = [central config registry](../src/config/registry.ts). Module-relative references such as billing/... refer to files under src/modules/. Migration numbers refer to migrations/. Settings keys in the reference column are identifiers, not instructions to edit the database. All 15 central registry defaults are represented below; additional service-local settings are listed where found. Actual configured values, legal requirements and account/provider terms have not been independently verified.

## 1. Billing and commercial policy

<a name="decision-b01"></a>

### B01 (Q1, C14.5) — Approve the actual package prices and who confirms them.

**Today:** Only fictional staging prices exist in Git; 12 active packages are recorded in the current architecture. Production must use confirmed dated prices; confirmation workflow pending.

**Why it matters:** Wrong prices bind families to the wrong amount. **If changed:** Changing the list affects new agreements, not existing snapshots.

**Recommendation:** Have owner/admin approve actual prices and record who and when; never use staging prices in production.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D Q1; T7, T9; C §14.5; seeds/staging-prices.sql.

### B02 (Q2) — Confirm who can issue invoices.

**Today:** Owner/admin only, manual monthly screen proposed; service exists, dedicated permission and routes pending.

**Why it matters:** Issuance creates a debt and potentially recognized revenue. **If changed:** Delegation needs a reviewed permission and audit design.

**Recommendation:** Keep owner/admin only; no sales issuance.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q2; H billing gap, C; billing/invoice-issuance.ts.

<a name="decision-b03"></a>

### B03 (C14.4) — Choose the billing cycle, invoice coverage and due-date rule.

**Today:** Family-level payment is established; family invoice with explicit dates in pilot, no automatic cadence. Fixed monthly date versus subscription anniversary, due dates, split currency, proration and eligible subscriptions not decided.

**Why it matters:** Determines when and how much families owe. **If changed:** Requires invoice scheduling, eligibility and period overlap rules; no retroactive edits.

**Recommendation:** Retain manual explicit family invoices until the complete cadence is approved.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** C §6, §14.4; T9; H billing gap; billing/invoice-issuance.ts.

### B04 (Q3) — Choose the overdue grace period and when an invoice becomes late.

**Today:** 7 calendar days after due date; due date and grace days inclusive, Cairo midnight after grace; advisory planner only, durable alerts pending. Range 0–30.

**Why it matters:** Controls collections and overdue reporting. **If changed:** A different grace period changes future alerts and thresholds.

**Recommendation:** Keep 7 days and Cairo calendar rule initially; no automatic suspension or charge.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q3; H overdue planner; finance.overdue_grace_days (R).

### B05 (Q6, C14.5) — Choose sibling discount amounts and eligibility and who approves other discounts.

**Today:** No automatic sibling calculation in accounting pilot; explicit line/invoice discounts. Percentage versus fixed amount, actual values and approval rules open; package discount must not be applied twice.

**Why it matters:** Affects contracted prices and revenue. **If changed:** Requires pricing and invoice rules with examples; existing agreed prices stay fixed.

**Recommendation:** Approve exact rules and examples before automation; keep additional discounts subject to approval.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D Q6; T9; C §14.5; H phase C.

### B06 (Q6 / phase C) — Confirm the standard administration discount limit.

**Today:** 20% combined gross cap; configurable 0–100%; invalid setting blocks; confirming actor's current cap applies.

**Why it matters:** Prevents unauthorized discounts. **If changed:** A new cap changes future drafts/confirmations, not confirmed history.

**Recommendation:** Keep 20% provisionally until actual discount rules are approved.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** H phase C follow-up; finance.invoice_discount_cap_bps (billing/invoice-drafts.ts).

### B07 (phase C) — Confirm the owner's higher discount limit.

**Today:** Owner-specific cap defaults to 100% when absent; total must remain positive. Owner override above standard is recorded. Role distinction is implemented; policy and numerical cap remain proposal by engineer and ChatGPT, unconfirmed by owner.

**Why it matters:** An override can materially reduce revenue. **If changed:** Lowering the cap restricts future owner confirmations and overrides.

**Recommendation:** Keep separate audited owner cap; approve a deliberate value before production.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phase C follow-up; finance.invoice_discount_owner_cap_bps (billing/invoice-drafts.ts); migration 0036.

**Engineer verification note (2026-11-27, AUD-015 / 0050):** Engineer reported verification of 540d2f7 (typecheck 0, full suite green). Before 0050, both issueInvoice and stageDraftInvoiceIssuance already required an active human owner/admin with matching actor and billing scope; no other role or service token could issue invoices through these supported services. Migration 0028 only required a user: prefix for a raw issuance receipt; it did not validate active role or match the invoice creator. Thus 0050 changes raw SQL behavior: new receipts require an active owner/admin matching the invoice creator, rejecting previously possible raw inserts by other/inactive users or fabricated actor references. This is defense in depth, not removal of a supported role permission. Existing receipts are not rewritten; exact authorized replay remains unchanged. Raw header-only invoices and later legacy fact mutation remain A06. Numerical caps remain unconfirmed; no new role, setting or production approval.

### B08 (phase C) — Approve how discounts are rounded and shared across invoice lines.

**Today:** Fixed amount or percentage at line and invoice level; invoice discount applies after line discounts, half-up to minor units, stable subscription ID order for distribution.

**Why it matters:** Small differences change debt and returns. **If changed:** Different rounding or ordering needs revised calculations and reconciliation tests.

**Recommendation:** Retain documented rule if accountant approves examples; do not change old invoices.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** H phase C; billing/invoice-drafts.ts.

### B09 (Q7) — Decide what families pay for a fifth weekly lesson in a month.

**Today:** Proposed charge only if set for that month; commercial package uses four weeks, reports use 52/12; no confirmed billing automation.

**Why it matters:** Avoids surprise charges and false revenue. **If changed:** Changes invoice eligibility and monthly calculation, not reporting hours formula.

**Recommendation:** Get explicit monthly policy before any extra charge.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q7; T9; C §14.14.

### B10 (Q8, C14.4) — Choose payment methods, manual versus recurring collection and receipt references.

**Today:** Manual recording; method names proposed editable, UUID transaction reference, no card or bank account data. No live collection or approved method list.

**Why it matters:** Determines proof of payment and settlement. **If changed:** A new provider/reference scheme needs scoped integration, reconciliation and security review.

**Recommendation:** Keep manual recording and opaque references until actual methods are confirmed.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q8; payment.methods (planned); C §3, §14.4; billing/validation.ts.

### B11 (Q9) — Confirm how zero-price historical subscriptions are imported.

**Today:** Accepted; no-list-price flag when no matching price; dedicated zero review flag planned. Register does not require formal approval.

**Why it matters:** A zero may mean missing data rather than free tuition. **If changed:** Rejecting zeros blocks imports; accepting them needs a review queue.

**Recommendation:** Keep acceptance for migration only with explicit review before billing.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** D Q9; T8; subscriptions/import-service.ts.

### B12 (Q10) — Confirm how far staff can backdate a payment request.

**Today:** 7 elapsed days for creators other than human owner/admin, including service tokens; 0–30; exact replay exempt, confirmation does not reapply creator window.

**Why it matters:** Backdates affect cash reporting and fraud risk. **If changed:** Lower values block older new requests; higher values allow more historical entries.

**Recommendation:** Keep 7 days, documented admin exception and audit.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q10, 3D2; finance.backdate_days_sales (R).

### B13 (Q10) — Confirm the permitted future timestamp tolerance.

**Today:** 5 minutes, editable 0–5; hard ceiling 5; applies on creation and confirmation, exact replay exempt.

**Why it matters:** Avoids recording receipts that have not arrived. **If changed:** Lower tolerance rejects near-future clocks; no raising above ceiling.

**Recommendation:** Keep 5 minutes only for clock skew, never predate actual receipt.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** D Q10, 3D1; finance.future_skew_minutes (R).

### B14 (Q13, Q18) — Approve the finance roles and whether direct payment recording remains available.

**Today:** Sales submits requests; another human owner/admin confirms or rejects. Direct recording is already restricted to human owner/admin at the service and HTTP route; sales and service tokens are blocked. Final scoped permission matrix and dedicated finance role remain open.

**Why it matters:** Separation of duties protects receipts. **If changed:** Changing roles or retaining a direct path changes authorization, audit and oversight.

**Recommendation:** Keep the already-approved human administration-only direct restriction; confirm whether administration should retain direct recording or use requests for all production receipts.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D Q13/Q18; H §2.2; billing/service.ts, billing/requests.ts.

### B15 (Q14) — Approve the payment rejection reason list and note policy.

**Today:** Eight pilot reasons: amount mismatch, no proof, wrong receiving account, duplicate, transaction not found/received, wrong currency, incomplete payment data, other (note required). Managed labels, ordering and deactivation preserve history.

**Why it matters:** Makes rejection reports useful and protects sensitive notes. **If changed:** Changing list affects future selections; past reason keys remain.

**Recommendation:** Confirm eight reasons; restrict note access and never enter personal or secret data.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q14; H §6; billing/rejection-reasons.ts; migration 0024.

### B16 (Q15) — Confirm the payment request review reminders and escalation schedule.

**Today:** Reminder 24h, escalation 3 days, late review 7 days; highest due marker only, no auto-reject, expiry, delete or approval. Pure planner; persistence and staff routing pending.

**Why it matters:** Avoids missed reviews and unintended financial decisions. **If changed:** Changes future marker timing; lowering thresholds can trigger catch-up.

**Recommendation:** Keep ordered 24h/3d/7d and advisory-only behavior.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q15; H §2.4; payment.request_reminder_hours, payment.request_escalation_days, payment.request_late_review_days (R).

### B17 (Q31) — Confirm the default number of invoices one payment may cover.

**Today:** 10, configurable 1–50; permanent UUID replay and hard ceiling 50. Lowered limit can leave oversized pending request blocked until policy permits or it is rejected. Register approval flag false.

**Why it matters:** Limits workload and misallocation risk. **If changed:** Changes new operations and pending confirmation; exact historical replay unaffected.

**Recommendation:** Keep 10; increase only after capacity and workflow review.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** D Q31; H §2.2; finance.max_allocations (R).

### B18 (Q4 / phase D) — Decide whether to accept overpayments or free-form advances.

**Today:** Ordinary payment must equal explicit allocations and fit invoice remainder. No free-form credits or direct overpayment; controlled credit lots now exist via corrections.

**Why it matters:** Prevents unexplained customer liabilities. **If changed:** Accepting advances needs distinct liability, receipt and settlement workflows.

**Recommendation:** Keep overpayment blocked until separate policy is approved.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D Q4; H phase D2; billing/service.ts, billing/credit-applications.ts.

<a name="decision-b19"></a>

### B19 (Q5) — Approve refund authority, reasons, expiry and execution evidence.

**Today:** Refunds disabled by default; separate active owner/admin approver and named requester; reasons duplicate payment, service cancelled, other. No expiry/revocation policy or actual transfer; execution rechecks available amount, approval does not reserve it.

**Why it matters:** Protects against double or unauthorized refunds. **If changed:** Different authorities, reasons, expiration or evidence need workflow and guards.

**Recommendation:** Keep disabled until two-person process, reason list, expiry/revocation and actual settlement proof are agreed.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D Q5; H billing gap step 4, phase D2; finance.refunds_enabled (billing/refunds.ts).

### B20 (phase D2) — Confirm how refunds interact with paid invoices, credits and conversion.

**Today:** Managed invoices require a confirmed credit-note origin from the same invoice and original allocation; one allocation per linked refund; consumes credit once. Legacy unlinked refund path retained; no refund of reversed payments or reversal-origin lots. No undo of first-payment conversion.

**Why it matters:** Prevents paying twice or recognizing returns twice. **If changed:** Different allocation, legacy or credit refund policies need accounting redesign and tests.

**Recommendation:** Keep strict linkage and block ambiguous legacy/refund-to-credit cases pending review.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phase D2; billing/refunds.ts; migration 0038.

### B21 (phase D1) — Approve the reasons for issuing a credit note.

**Today:** Correction, service cancelled, other; configurable list, invalid setting blocks.

**Why it matters:** Explains why debt or recognized revenue is reduced. **If changed:** Changes future selection and confirmation, not historical reasons.

**Recommendation:** Keep the three reasons until owner/accountant approves a fuller list.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** H phase D1; finance.credit_note_reason_codes (billing/credit-notes.ts).

### B22 (phase D1) — Approve how a credit note reduces an invoice and creates credit.

**Today:** Only live managed confirmed invoices; first reduces unpaid debt, then creates family credit for surplus; cumulative notes capped by invoice total; surplus requires reconciled cash (at most 20 contributing payments). No fake cash receipt.

**Why it matters:** Protects customer balance and revenue. **If changed:** Changing order, eligible invoices or limit changes debt/credit accounting.

**Recommendation:** Keep debt-first, same-currency and reconciled-origin constraints.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phase D1; billing/credit-notes.ts; migration 0037.

### B23 (phase D2) — Approve when a recorded payment may be reversed and the allowed reasons.

**Today:** Full reversal only; cash correction for erroneous receipt or retained money to credit. Both original and correction periods open; legacy invoice leg, confirmed credit note, credit application or refunded payment blocks reversal (169/186b [run]); draft-only note, partial payment and split managed allocations are not blockers; reasons correction, duplicate payment, recording error, reallocate, other. Not an actual bank transfer.

**Why it matters:** Separates error correction from repayment and protects history. **If changed:** Partial or closed-period payment reversals need a separately reviewed workflow.

**Recommendation:** Keep restrictive two-mode rule and approve a reason catalog before exposure.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phase D2; billing/payment-reversals.ts; migration 0038.

### B24 (phase D2) — Approve how existing family credit may be spent or returned.

**Today:** One specific confirmed origin, one invoice, same live family and currency, within both remaining balances. No arbitrary positive credit, FX or refund of reversal-origin lots.

**Why it matters:** Stops double spending and credit transfer errors. **If changed:** Allowing transfers, other refund sources or FX requires additional controls.

**Recommendation:** Keep explicit origin and prohibit unsupported cases until reviewed.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phase D2; billing/credit-applications.ts.

### B25 (phase C) — Approve cancellation, void and replacement of invoices.

**Today:** Draft cancellation allowed; confirmed managed unpaid invoice can be reversed and replaced in same lineage. Original and correction months open; only reconciled unpaid or fully reversed allocations; unrelated overlaps remain blocked. Reasons correction, duplicate, service cancelled, other.

**Why it matters:** Preserves history while correcting debt. **If changed:** Allowing paid or legacy voids or closed originals requires distinct reviewed correction rules.

**Recommendation:** Keep controlled unpaid void/reissue and use credit notes for eligible paid corrections.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phase C/D2; billing/invoice-lifecycle.ts, billing/invoice-drafts.ts.

### B26 (Q12) — Choose exchange-rate and currency policy for accounting versus marketing reports.

**Today:** Accounting has USD and EGP separately, no FX; register proposes daily manual EGP per USD, legacy Meta stores row rate and roadmap mentions monthly rate. No single confirmed FX policy.

**Why it matters:** Mixed currencies and inconsistent rates distort totals. **If changed:** Any conversion needs explicit rate source, date, rounding and separate report rules.

**Recommendation:** Keep ledger separate by currency; resolve daily versus monthly marketing conversion with owner/accountant.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q12; T12; C §12; meta/validation.ts; H phases A/H.


## 2. Accounting, expenses, payroll and financial close

### A01 (phase A) — Approve the accounting chart and revenue/expense category list.

**Today:** Provisional accounts for cash, bank, gateway clearing, receivables, family credit, salary and expense payable, tax payable, opening equity, tuition/registration/courses/materials/other income, discounts/returns and expense categories. Owner-only catalog management; versions preserved.

**Why it matters:** Determines classification and financial statements. **If changed:** Different account mappings affect future postings; history needs explicit correction, not rewrite.

**Recommendation:** Have accountant approve chart, tax and category mappings before activation.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phase A; migrations/0031_ledger_seed.sql; billing/ledger-catalog.ts.

<a name="decision-a02"></a>

### A02 (phase B) — Choose when tuition revenue is recognized.

**Today:** Invoice issuance date: gross tuition less discounts, net receivable. Not a service-delivery recognition model; legacy report is cash-basis.

**Why it matters:** Changes reported profit and timing of liabilities. **If changed:** Service-delivery or deferred-revenue policy requires reviewed new accounting design and transition.

**Recommendation:** Do not approve accrual timing until accountant confirms; keep cash and accrual reports distinct.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phase B; billing/ledger-legacy.ts; C §12.

### A03 (phase B/E/F) — Choose actual settlement accounts for receipts, refunds and payouts.

**Today:** Generic cash account used for payments, refunds, expense and payroll settlement; bank and gateway clearing seeded but not selected by method. No real bank reconciliation.

**Why it matters:** Cash balance may not match actual holding account. **If changed:** Method-to-account mapping, clearing, fees and reconciliation need new approved rules.

**Recommendation:** Keep generic cash in simulation only; map real methods with accountant before production.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phases B/E/F; billing/ledger-legacy.ts, billing/expense-ledger.ts, billing/payroll-ledger.ts.

### A04 (phase B) — Approve which date a receipt or refund belongs to.

**Today:** Cairo local invoice creation, payment paid-at, refund recording timestamp; refund effective date not confirmed. Reversals use actual posting day.

**Why it matters:** Controls monthly revenue, cash and corrections. **If changed:** Actual settlement date policy may require explicit new field and reconciliation.

**Recommendation:** Approve actual effective refund date and Cairo reporting boundary before use.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** H phases B/H, refund primitive; billing/ledger-legacy.ts.

**Technical maintenance note (2026-11-27, AUD-002):** The versioned read-only Cairo ledger calendar uses Intl Africa/Cairo data, with UTC coverage 1970-01-01 inclusive through the end of 2050 (2051-01-01T00:00:00.000Z exclusive; table end year 2050, not a statutory DST end year). The future intervals are valid only while Egypt's DST law remains unchanged: the referenced tzdata has rules from 2023 with no end year, starting the last Friday of April at 00:00 local and ending the last Thursday of October at 24:00 local. The fixed 2026–2030 UTC transition test supplements the runtime parity test. Dates outside coverage fail closed in the legacy posting adapter and are reconciliation mismatches for existing posted journals; do not guess an offset, rewrite historical journal dates, or automatically reopen periods. Extend the calendar with a new reviewed migration **before 2050**, and review changes to IANA tzdata/Egyptian law sooner if needed; rerun every interval boundary and ±1-second parity test against time.ts. This records a technical maintenance requirement (proposal by engineer and ChatGPT, unconfirmed by owner), not approval of A04's unresolved refund-effective-date policy, source activation, or production.

<a name="decision-a05"></a>

### A05 (phase A/B) — Approve activation of financial posting types individually.

**Today:** All seeded source types inactive: invoices, payments, refunds, credit notes/applications, payment reversals, expenses, expense payments, payroll accrual/payment, ad spend and journal reversal. New registrations inactive. Disabled event adapters can mark events done without posting; backfill required.

**Why it matters:** Premature activation may post incorrect money or leave gaps. **If changed:** Activation requires reviewed adapters, owner action and complete reconciliation.

**Recommendation:** Keep all off until independent review, staging reconciliation and explicit per-source approval.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phases A/B/E/F; migrations/0031_ledger_seed.sql, 0042_expense_posting.sql; billing/ledger-catalog.ts.

<a name="decision-a06"></a>

### A06 (Q11 / BILL-IMM-03; formerly M-03) — Approve financial immutability, retention and correction boundaries.

**Today:** Posted journal facts and new histories immutable; legacy payment/invoice raw protections not fully applied (BILL-IMM-03 draft). Derived status and approved canonical family ownership may change.

**Why it matters:** Protects audit evidence and historical balances. **If changed:** Changing retention or correction approach requires reviewed migrations and legal/accounting approval.

**Recommendation:** Complete BILL-IMM-03 with sanctioned exceptions; never directly edit/delete confirmed financial facts.

**Remaining allocation gap (2026-11-27; feedback from the relayed reviewer run, not independently verified by the engineer on AUD-003/004, de6c8b7 and 35cf98c):** Migrations 0047 and 0048 prevent UPDATE of invoice_id and invoice_status_after respectively, but ordinary recorded payment_allocations are not yet append-only. **Allocations can still be moved via delete+insert until A06 is decided.** DELETE, DELETE followed by re-INSERT, or INSERT OR REPLACE can remove or replace an allocation where existing credit-note/reversal and INSERT constraints permit; amount and deleted_at remain mutable in those cases. Passing the two UPDATE probes does not close these paths.

**Proposed A06 fix (not yet approved):** Once a payment is confirmed/recorded, its allocation must remain a permanent financial fact. Add DB append-only guards that reject DELETE and replacement (including INSERT OR REPLACE by existing ID or payment/invoice key), and reject changes to amount and deleted_at. Prevent equivalent identity changes through id, payment_id or currency; retain the 0047/0048 guards. Do not depend on SQLite replacement firing DELETE triggers. Define the confirmation boundary explicitly, covering direct recorded payments as well as confirmed payment requests; review any genuinely unconfirmed fixture/staging path separately. Correct errors with authorized reversal/correction records, not by editing or hiding the old allocation. Keep live invoice settlement status and approved canonical family ownership changes distinct from immutable allocation facts. Do not rewrite existing rows; flag historical discrepancies for reviewed correction. Require negative raw SQL tests for DELETE, delete/re-insert, REPLACE, amount and deleted_at, and positive normal payment, replay, reversal and merge tests.

**Existing deliberate corruption fixtures to review before A06 (line numbers at 849c4f0):**
- `test/billing-ledger-legacy.test.ts:198` — changes allocation amount to detect historical reconciliation drift.
- `test/billing-invoice-lifecycle.test.ts:289` — soft-deletes allocation to test payment-link filtering independently of payment deletion.
- `test/billing-requests-hardening2.test.ts:124,127–128` — swaps allocation amounts or deletes/re-inserts a deliberately mismatched unconfirmed payment-request fixture for the positive confirmation control.
- `test/billing-refunds.test.ts:254` — deletes allocation before intentionally corrupting original payment currency to test refund replay rejection.
- Also review test teardown DELETEs (including `test/billing-ledger-reports-hardening.test.ts:79`), separately from deliberate corruption. Sweep all tests/support before any A06 migration. Use isolated historical fixtures or explicitly approved setup adaptations, preserve assertions unless the owner explicitly approves a changed invariant expectation, and restore all guards. No production bypass.

**Narrow A06 attribution follow-up (2026-11-27; engineer requested implementation):** Migration 0056 protects period_start, period_end and due_date on receipt-backed legacy invoices; no authorized post-issue due-date editing service was found in the reviewed billing paths, and managed invoices already freeze it. A future reschedule requires separate explicit approval and audited design. family_id can change only to a nondeleted canonical descendant-of-merge destination whose reverse merge ancestry contains OLD.family_id, matching 0035. The existing billing family.merged handler retains its audited transaction and canonical target recheck; no arbitrary reassignment, move backwards or move to a merged intermediate. The DB guard proves lineage, not caller identity; the authorized service/runtime and audit remain the application boundary. This does not approve P02 or change original issuance replay behavior after merge. Legacy invoice status is intentionally not frozen by 0056: existing settlement transitions remain allowed and inconsistent status is detected by reconciliation, not prevented by 0056. The DML trigger does not protect against privileged DDL; restrict DB credentials and schema-changing access. The merge exception trusts families.merged_into_id/deleted_at, which a privileged raw SQL writer can falsify; restrict raw DML access and require the authorized audited merge path. updated_at remains subject to existing behavior; unreceipted invoices, allocation immutability, remaining legacy header/line facts and historical drift remediation remain out of scope. No history rewrite. Unconfirmed by owner; accountant and privacy/legal review needed before production. Regression test authored before migration; engineer verified at a2b734e3b92527275e231a98716f49d0a237029b.

**Decision remains open:** A06 requires explicit owner approval of the append-only boundary, correction/retention rules and fixture adaptations before implementation.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D Q11; H billing gap BILL-IMM-03, phases A–D; docs/M03-BILLING-IMMUTABILITY-DRAFT.sql.

<a name="decision-a07"></a>

### A07 (phase B/H) — Approve who closes and reopens accounting periods and the readiness rule.

**Today:** Owner-only versioned close/reopen, month-wide across currencies; global reconciliation and unfinished journals block close. Admin checklist review only. No automatic reopen.

**Why it matters:** Protects prior financial statements. **If changed:** Changing to per-currency or per-period gates requires reviewed accounting and DB changes.

**Recommendation:** Keep global fail-closed gate and owner-only audited reopening.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phases B/H; billing/ledger-periods.ts, billing/ledger-close-checklist.ts; migration 0033.

### A08 (phase G/E/F) — Approve how late documents from closed periods are recognized.

**Today:** Ad spend, expense and payroll may post on first day of first subsequent open month already begun, only with explicit reason; original date retained; if none, stay pending. Not a retroactive restatement; legacy invoice/payment correction differs.

**Why it matters:** Changes which month bears an expense and preserves locked history. **If changed:** Alternative restatement requires owner-controlled reopening or new correction policy.

**Recommendation:** Keep explicit deferral pending accountant approval; never silently move or reopen dates.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D phases G/E/F; H phases G/E/F; billing/ledger-deferral.ts.

### A09 (phase B) — Approve treatment of legacy data and corrections discovered after closing.

**Today:** Reconcile and backfill exact sources; legacy header-only invoices allowed when valid; ambiguous legacy refunds, unsupported or duplicate postings and orphan drafts block close. Legacy writes into a closed period may create a new gap after close.

**Why it matters:** Incomplete historical records can misstate balances. **If changed:** Adoption, opening balances or corrections require reviewed cutover and controlled maintenance.

**Recommendation:** Resolve all issues and approve opening balances before activation; do not fabricate or auto-repair facts.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H phases A/B/C/D; billing/ledger-reconciliation.ts.

### A10 (phase E) — Approve expense categories and who can manage them.

**Today:** Versioned active expense categories managed by owner. Seeds: teacher compensation, bonuses, training, administration salaries, commissions/referrals, advertising, marketing production, software/platforms, gateway/bank fees, tax, charity/zakat if applicable, other expense. No hardcoded new category list.

**Why it matters:** Affects expense classification and tax reporting. **If changed:** Future changes use new mapping versions; existing history unchanged.

**Recommendation:** Have accountant approve applicability and mappings, including tax/charity; keep historic versions.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D phase E; H phase A/E; migrations/0031_ledger_seed.sql; billing/ledger-catalog.ts.

### A11 (phase E) — Approve when an expense becomes payable and when settlement is recorded.

**Today:** Confirmation recognizes expense against expense payable; draft does not. Same-currency partial settlement permitted after recognition, not future or locked, up to balance. No actual transfer.

**Why it matters:** Avoids double counting expenses or paying too much. **If changed:** Cash-basis or prepaid-expense model needs new accounting workflow.

**Recommendation:** Keep accrual then separate settlement pending accountant review.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D phase E; H phase E; billing/expense-ledger.ts.

### A12 (phase E) — Approve corrections and refunds for expense documents.

**Today:** Unpaid confirmed expense may be voided by exact reversal in current open Cairo month even if original closed; no paid void, settlement reversal or expense refund implemented.

**Why it matters:** Protects vendor liability and cash history. **If changed:** Paid corrections need separate cash/expense adjustment and approval model.

**Recommendation:** Keep paid corrections blocked until independently reviewed policy exists.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D phase E; H phase E; billing/expense-ledger.ts.

<a name="decision-a13"></a>

### A13 (phase F, C14.10) — Approve the teacher salary and rate calculation model.

**Today:** Owner/admin manually enters amount and currency; no rates or lesson-hour calculation in pilot. Hourly/fixed, subjects, lesson duration, trial/makeup/absence rules, proration, currency and effective dates open.

**Why it matters:** Teacher compensation and payroll liabilities depend on these rules. **If changed:** Automatic calculation requires explicit model, source hours and independent review.

**Recommendation:** Keep manual entry and documented approval until owner confirms full rate model.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D phase F; H phase F; C §14.10; billing/payroll.ts.

### A14 (phase F) — Approve the payroll period, eligibility and duplicate-salary rule.

**Today:** Inclusive Cairo service period, recognition on end date (or explicit deferral); non-voided confirmed periods cannot overlap for same teacher across currencies. Inactive nondeleted teacher may earn pay; deleted teacher cannot get new confirmation, existing liabilities retained.

**Why it matters:** Prevents double salary or unpaid earned wages. **If changed:** Split components, overlapping periods, other date or deleted-teacher rule require reviewed changes.

**Recommendation:** Keep current conservative rule; explicitly decide components, pay cycle and eligibility.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D phase F; H phase F; billing/payroll.ts, billing/payroll-ledger.ts.

### A15 (phase F) — Approve payroll payment and correction policy.

**Today:** Salary expense against salary payable; partial payments same currency up to balance, after recognition, not future/locked; unpaid void in current open month; no paid void or settlement reversal/refund.

**Why it matters:** Prevents duplicate payroll expense and overpayment. **If changed:** Other settlement/correction rules need separate authorized journals.

**Recommendation:** Keep separate recognition/settlement; block paid corrections pending policy.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D phase F; H phase F; billing/payroll-ledger.ts.

### A16 (phase H) — Approve report definitions and what is visible in financial drill-down.

**Today:** Posted journal lines only for ledger totals; Cairo posting dates, separate currencies, reversal under original source on actual reversal date, gross cash includes internal transfers. Control balances are not invoice aging; legacy cash revenue is separate. No identity/free text in drill-down.

**Why it matters:** Prevents mixing revenue with cash or displaying misleading balances. **If changed:** Formal cash flow, historical aging, FX or broader detail needs separate reviewed reports.

**Recommendation:** Keep definitions and clear labels; request separate historical subledger where needed.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D phase H; H phase H; billing/ledger-reports.ts.

### A17 (phase H) — Approve the production reporting and reconciliation volume plan.

**Today:** Pilot hard limits: 500 posted lines per report selection (not page); page 1–100, journal 20 lines, source history 500. Larger queries fail, no truncation. Expense/payroll reports bounded similarly; global close scan cost unmeasured.

**Why it matters:** Real data could exceed pilot free-tier capacity. **If changed:** Needs measured scalable summaries or reviewed export before large periods are usable.

**Recommendation:** Keep fail-closed limits until measured replacement; approve report scope and no paid fallback.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** H phases A/B/E/F/H; billing/ledger-reports.ts.

<a name="decision-a18"></a>

### A18 (phase I / review) — Authorize production money logic only after qualified independent review.

**Today:** Money logic reviewed by ChatGPT only, not an independent human review. The engineer reports test verification; no accountant/legal sign-off evidenced in repo. Phase I financial simulation and independent review remain required.

**Why it matters:** Tests cannot establish accounting or legal correctness. **If changed:** Skipping review leaves recognition, tax, refunds, privacy and liabilities unapproved.

**Recommendation:** Obtain independent human accountant and qualified lawyer review plus sandbox/CI/mutations and reconciliation before activation.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D status, phases E–H; H §§5–7, phases A–H; T9; C §13.


<a name="decision-a19"></a>

### A19 (SIM-FIN-009) — Choose how to record a cash receipt dated in an already closed accounting period.

**Before A19 (historical baseline):** The legacy payment path can accept a valid payment against an open invoice even when its receipt date falls in a locked month. Recording the payment, allocations and event commits before the separate ledger posting. The ledger derives its posting date from the Cairo date of the recorded receipt (paid_at); a locked month rejects that posting, including ordinary backfill. The resulting missing-posting reconciliation issue blocks the next close globally until resolved through an authorized procedure. Backfill alone cannot resolve a locked date; reopening is owner-only. Neither atomic rejection of the original payment nor automatic next-open-period deferral is implemented. The finance simulation report describes the strict atomic-rejection probe as a static finding pending verification; the engineer reported the finding for this decision, not an approved policy.

**Why it matters:** Money actually received must not disappear from the record, but a receipt without its journal understates ledger cash and can misstate receivables and prevent period closure.

**If changed:** (a) Reject payments dated in a closed period: protects the lock, but requires a separate controlled way to capture money already received; (b) accept the actual receipt and defer ledger posting to the next eligible open period with an explicit authorized reason, retaining the original receipt date and immutable audit trail (analogous to ad spend, expenses and payroll); (c) retain today's behavior with a documented admin procedure for monitoring and resolving missing postings, escalating any reopening to the owner. No silent date change, fabricated receipt date or automatic reopening in any option.

**Recommendation:** Option (b), subject to independent accountant review and owner approval. It preserves evidence of real cash received while protecting closed statements, but shifts ledger recognition to a later period and requires explicit reconciliation/deferral semantics and atomic or otherwise durable, guarded handling of payment recording, confirmation, retry and period-close races. Until implemented and verified, do not assume any receipt deferral exists.

**Technical proposal (2026-11-27):** Option (b), proposal by engineer and ChatGPT, unconfirmed by owner. 011's role is code review only, not decision or owner approval. No exact reviewer checkout SHA supplied; engineer verification is specifically at 76add772b3583b66cdd70aa1ad5b216b113df27c, not an 011 sign-off. Capture actual `paid_at` and `created_at` unchanged; post to the first eligible open Cairo month (`posting_date`, first day) with immutable `payment_posting_deferrals` evidence, fixed `closed_period_late_receipt` reason and original close reference when versioned. The receipt, allocations, invoice settlement status, journal, evidence, audit/outbox and request confirmation commit together when the payment ledger source is active. Recheck source activation and period eligibility at commit, retry using the same idempotency key and a fresh transaction; never auto-reopen or re-date a committed receipt. Keep disabled sources disabled. Reconcile documented deferrals as valid postings, not missing journals; preserve historical proof despite subsequent reopen/close and use the actual original journal date for reversal eligibility. A new reversal posts on the current Cairo calendar day/month, and both actual posting and correction periods must be open; preserve the original deferral evidence and exact committed reversal replay. Independent SQL and runtime receipt calendar dates must agree. Commit 141d063668990b13c6aa8ba8a479b847f436314d reordered reversal checks, retained the finite-date and SQL/runtime calendar comparison, and added a fail-closed canonical paid_at round-trip check; it did not remove dead code. No eligible open period within the existing 120-month review bound fails closed; do not claim cash was recorded. This design preserves cash evidence and locked accounts without double revenue recognition. Existing missing historical postings require authorized reconciliation/backfill, not a silent historical rewrite.

**Risk / status:** Critical (money); **unconfirmed by owner, accountant review needed before production**. Technical agreement is not production approval. Money logic reviewed by ChatGPT only, not an independent human review.

**Reference:** [Finance simulation SIM-FIN-009](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/pilot/finance-sim/docs/FINANCE-SIMULATION-REPORT.md); billing/service.ts (checkPayment, record and payment staging), billing/ledger-legacy.ts (postingDate, stageLegacy), billing/ledger-reconciliation.ts (backfillLedgerSource), billing/ledger-periods.ts, migration 0033. Related A04/A07/A08/A09, B12/B14. Implementation: migration 0053 and commits 01943f9, de07852, 76add77; engineer reports typecheck 0 and 1575 suite tests (including two expected failures) at 76add77. H SIM-FIN-009 handoff.


### A21 (R2-06) — Closed-period legacy refund posting.
**Technical proposal:** A19-style explicit deferral for unlinked historical refunds — proposal by engineer and ChatGPT, unconfirmed by owner. Owner has not confirmed; accountant review required before production. Active unlinked refund recording stages its original Cairo recording-day journal and refund, audit and outbox atomically; current closed month with no eligible already-started later month fails closed, without a fabricated date or automatic reopening. Existing disabled source behavior remains unchanged. Human owner/admin backfill only may defer a valid historical missing refund to day 1 of first eligible open Cairo month (120-month bound, no future date); preserve original created_at, currency, amount and approval, append immutable refund_posting_deferrals evidence with closed_period_late_refund and original close reference. Events cannot authorize new deferrals. Linked credit-note refund retains its atomic current-day settlement; no new refund effective-date field or cash-transfer behavior. Reconcile using immutable posting date evidence, preserve exact replay and report actual recorded date separately. A04 effective refund date remains unresolved. Money logic reviewed by ChatGPT only, not an independent human review.

### A20 (AUD-013) — Approve the allowed accounting correction and deferral reason codes.

**Today:** Credit notes have a validated reason-list setting and some other workflows already use fixed reasons. Expense/payroll cancellation, void and deferral and certain ad-spend reason paths currently validate code syntax rather than an approved business allowlist. The engineer reported that the AUD-013 fictional numeric reason passed entry and was stored. This is an open policy gate, not evidence of a violated approved catalog.

**Why it matters:** A syntactically valid but unapproved reason may undermine consistent correction review or carry personal data into immutable financial history and reports.

**If changed:** Choose (a) a small fixed operation-specific catalog, or (b) an owner-managed audited catalog with activation/deactivation and stable historical keys. Confirm the actual allowed codes for each operation; existing approved credit-note/refund/payment-reversal reason rules are not automatically replaced. No arbitrary text in reason-code fields and no retroactive rewrite of stored reasons; review authorized exact replay of historical values separately from acceptance of new operations.

**Recommendation:** Start with a small operation-specific allowlist, preserving existing reason semantics and stable historical evidence; add managed settings only after explicit approval. Obtain owner/accountant agreement on exact values before implementation, and qualified privacy review of any exceptional text field.

**Technical proposal (2026-11-27):** Fixed operation-specific lists, proposal by engineer and ChatGPT, unconfirmed by owner; 011's role is code review only; no exact reviewer checkout SHA supplied (no claim of sign-off). Expense cancel: correction, duplicate, expense_cancelled, retired_category; expense void: correction, duplicate, expense_cancelled; payroll cancel: correction, duplicate, incorrect_calculation, retired_category; payroll void: correction, duplicate, incorrect_calculation. Deferrals: late_expense, late_salary, late_restatement or late_ad_spend (advertising), and existing A19 closed_period_late_receipt. Ad base: NULL; manual adjustment: correction, recording_error, platform_credit; API adjustment: platform_restatement. Existing invoice, credit-note, refund, payment reversal and payment-request rejection policies remain unchanged. No other/free text in new lists. Enforce at DML and service boundaries; existing facts and authorized exact replays remain valid, unknown legacy values are not rewritten or treated as financial mismatch. No new dynamic settings.

**Risk / status:** **Unconfirmed by owner, accountant and privacy/legal review needed before production.** AUD-013 acceptance pending engineer verification of 0054 and service implementation.

**Reference:** H AUD-013; billing/ledger-common.ts:12, expense-ledger.ts:73, ledger-reports.ts:76–80; related B21/B23/A08/A12/A15/P01. [Evidence probe at 3642ef9](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/3642ef9ed4ddc726a4720d3ff5c6bc11f42476b1/test/accounting-invariants.test.ts).

## 3. Privacy, legal, security and access

<a name="decision-p01"></a>

### P01 (phase E / AUD-014) — Approve what may be entered in expense payee and description fields.

**Today:** Intended policy is nonpersonal operational labels; classified other, immutable and no family link. Syntax validation is not PII detection; the engineer reported AUD-014 accepted and stored a fictional personal-text example. Receipt reference opaque non-URL token; no files, names, contacts, bank/card data or secrets. Owner/admin expense detail intentionally includes operational labels; ledger drill-down omits them.

**Why it matters:** Accidental personal data may become permanently embedded in history.

**If changed:** Choose the entry boundary: controlled nonpersonal catalog labels (recommended) or a separately reviewed operational-text process with demonstrable privacy controls. If natural-person payees are actually required, approve a separate privacy-aware identity design, retention and legal redaction procedure; do not place them in immutable labels. Confirm who manages the permitted labels and how accidental personal text in existing history is escalated and remediated without rewriting financial facts.

**Recommendation:** Use controlled nonpersonal labels, owner/admin-only approved reads; no real expense entry until entry and accidental-PII controls exist. A regex alone is not a reliable PII detector. No ad hoc erasure of financial history; qualified privacy/legal review and owner approval required.

**Technical proposal (2026-11-27), unconfirmed by owner. [read]** Fixed nonpersonal labels in existing payee_label and description fields confirmed in expense-labels.ts at `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49` (lines 4–6, 10–11, 14–15); migration 0055 compared value by value, equal [run] (Part 191/191b). relayed reviewer run, not independently verified by the engineer; no owner or human-review sign-off. Payees: software_provider, advertising_platform, marketing_provider, training_provider, telecom_provider, financial_provider, government_entity, operational_supplier, charity_organization. Descriptions: software_subscription, hosting_service, advertising_cost, content_production, design_service, training_cost, communication_cost, transaction_fees, tax_payment, equipment_purchase, operational_service, charitable_expense. New drafts/revisions accept catalog codes only. New transitions copy only known codes; unknown historical values become reserved legacy_payee/legacy_description in the new row, never in the original history. Preserve category, currency, amount, expense date, ledger and settlement facts exactly. Normal reads suppress unknown metadata and historical reasons; no raw history export through ordinary application reads. Receipt reference: optional system-generated internal reference bound to the expense ID (new create input null or internal_receipt; stores receipt_<expense_id>; revision may reuse its own canonical reference). No external text, payment identifiers or attachment proof; no file storage. Historical exact replays remain authorized and read-only, normal reads mask unsafe metadata. Old unsafe references are retained in existing rows and omitted from new transitions and ordinary reads. Exact authorized historical create replay remains read-only. No automatic historical erasure; controlled privacy/legal review and a separately approved redaction/retention procedure are required.

**Risk / status:** Critical privacy policy; **unconfirmed by owner, accountant and privacy/legal review needed before production.** AUD-014 acceptance pending engineer verification of 0055 and service/read protections.

**Reference:** D phase E privacy entry; H phase E / AUD-014; src/worker/privacy.ts; billing/expenses.ts:19–22,33. [Evidence probe at 3642ef9](https://github.com/ahmedprofservices-droid/wahy-academy-system/blob/3642ef9ed4ddc726a4720d3ff5c6bc11f42476b1/test/accounting-invariants.test.ts).

### P02 (Q11 / merge) — Approve moving the family reference on posted invoices and payments when duplicate families merge.

**Today:** Billing merge handler updates family reference and update timestamp on invoices, payments, requests and drafts; audit records source family. Amounts, dates, journal facts remain unchanged; erased target request notes cleared. Credits follow source references.

**Why it matters:** Canonical ownership changes access and family balances without changing money. **If changed:** Freezing original family IDs instead would require an alias/lineage read model and revised privacy/reconciliation rules.

**Recommendation:** Keep audited canonical reference exception, preserve original money facts and test traceability with accountant/lawyer.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** H BILL-IMM-03, phases C/D2; billing/handlers.ts (onFamilyMerged); src/worker/privacy.ts.

<a name="decision-p03"></a>

### P03 (phase F, T5) — Approve the lawful teacher-data retention and erasure process.

**Today:** Owner previously chose disable/unlink normally, erase only on legal request; no teacher erase implementation. Opaque teacher reference in payroll; name/contact excluded from new payroll records. Existing teacher audit may hold name.

**Why it matters:** Teacher and payroll data remain identifiable through references and backups. **If changed:** Erasure/pseudonymization needs a reviewed process preserving lawful financial records.

**Recommendation:** Define legal retention, pseudonymization, audit and backup handling before real teacher erasure requests; do not claim anonymization.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D phase F; H phase F; T5; src/worker/privacy.ts.

### P04 (Q23) — Confirm who may read lesson, conflict and subscription notes.

**Today:** Proposed owner/admin/coordinator; teacher own lesson only. Subscription stop/pause notes limited to admin/coordinator per prior review; HTTP projection coverage still requires review; UI hiding is insufficient.

**Why it matters:** Free text may contain family/child data. **If changed:** Broader access changes server projections, exports and AI ceilings.

**Recommendation:** Keep least privilege and verify every HTTP response; resolve exact subscription/teacher scope.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D Q23; H §2.2; T7; C §11.

### P05 (phase F) — Approve who may see teacher payroll and their own payslip.

**Today:** Accounting payroll reads owner/admin only; roadmap teacher own hours/pay only, own-payslip route and scope not implemented. No sales/marketing/coordinator payroll detail.

**Why it matters:** Salary is confidential. **If changed:** Teacher access requires own-scope projection and permission review.

**Recommendation:** Keep owner/admin for accounting and separately approve teacher-own payslip only.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D phase F; H phase F; C §11; billing/payroll.ts, billing/payroll-ledger.ts.

<a name="decision-p06"></a>

### P06 (Q16/Q18/Q29) — Approve the financial permission matrix and token boundary.

**Today:** Owner/admin finance, sales requests, marketing aggregate revenue only, coordinator/teacher no billing detail; currency/amount hiding is fixed security requirement. Ordinary tokens cannot record/confirm money; scoped tokens may submit pilot requests. No dedicated finance role.

**Why it matters:** Unauthorized financial access or writes expose confidential money. **If changed:** Dedicated finance role or trusted gateway needs explicit scoped contract changes.

**Recommendation:** Keep existing human-only financial approval and least-privilege projections; approve any new scope separately.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D Q16/Q18/Q29; H §2.2; C §11.

### P07 (C14.11, C14.13) — Approve family contact visibility and trial-group privacy.

**Today:** Teacher sees trial IDs, no child name in trial display; parent phone not approved for teacher. Multiple families in one WhatsApp group expose numbers; single-family versus shared groups undecided.

**Why it matters:** Parents and children may be identified without consent. **If changed:** Broader access needs scoped API, notices and consent review.

**Recommendation:** Prefer minimum necessary teacher details and separate family groups pending owner/legal decision.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** T6; C §11, §14.11/13.

<a name="decision-p08"></a>

### P08 (C11) — Approve family erasure, financial retention and handling of merged or erased records.

**Today:** Family anonymization removes personal fields and retains payment facts/dates; subscription closes with erased reason, hours separate from churn. Refund/correction services reject closed families; overdue-alert policy for merged/erased families open.

**Why it matters:** Erasure must balance privacy and financial retention. **If changed:** Alternative retention or corrections on erased families need approved process and guards.

**Recommendation:** Keep existing erasure protections and have lawyer/accountant define retention, lawful correction and alert behavior.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** C §11; T3/T7; H overdue/refund/BILL-IMM-03; billing/handlers.ts.

### P09 (T3) — Approve retention and redaction of free text outside ordinary family records.

**Today:** Audit redaction exists; backlog includes raw errors, events/jobs payloads, task titles, phone numbers in notes, and login/session cleanup. Exact retention windows not selected.

**Why it matters:** Personal data can leak through logs and exports. **If changed:** New retention or redaction rules need reviewed cleanup and guards.

**Recommendation:** Keep data minimal, fixed safe error codes and reviewed retention schedule; no raw personal data in logs.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** T2/T3/T11; C §11; H §§3/5.

### P10 (C14.16) — Approve how testimonials and children's media may be used.

**Today:** Scoped consent with evidence and revocation planned; no confirmed evidence method; no child media without specific consent; recommendation in roadmap is no child media.

**Why it matters:** Ads can expose children and family data. **If changed:** Broader usage needs explicit consent, withdrawal and legal review.

**Recommendation:** Avoid child media; approve written evidence and enforce withdrawal by scope.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** C §6, §14.16; T phase 2.

<a name="decision-p11"></a>

### P11 (legal) — Approve privacy notice, lawful processing, data locations and retention with counsel.

**Today:** No qualified legal approval evidenced. Handoff flags US child privacy applicability, Egyptian data protection, religious context, staff data and other jurisdictions; parent portal deferred until legal review.

**Why it matters:** Cross-border and child data raise legal obligations. **If changed:** Changes may affect storage, consent, providers and access.

**Recommendation:** Require qualified lawyer review of applicable law, notices, retention, transfers and processor agreements before real data or integrations.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** C §11; T phase 4; H §5.

### P12 (security) — Approve any changes to login safety after staging measurement.

**Today:** Owner/admin 2FA required; 5 failures, 15-minute window and lock; PBKDF2 100,000 iterations, free-tier CPU measurement pending. Owner username lockout abuse and separate password/TOTP counters backlog.

**Why it matters:** Weakening login protections or lockout abuse risks account security. **If changed:** Changing hashing or lock strategy needs security review, not ordinary settings.

**Recommendation:** Keep 2FA and current protections; approve reviewed alternative only if measurements require it.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** T2/T3; C §11; core/auth.ts.

### P13 (config) — Approve who may change sensitive settings and how approval is recorded.

**Today:** Core history staging exists; reasons required for registered sensitive values; no complete management UI/approval enforcement. No secret, price or hard security invariant in general settings history.

**Why it matters:** Unreviewed settings can alter operational and money behavior. **If changed:** Different delegation needs authenticated approval and audited versioning.

**Recommendation:** Owner approves exact scope/value; use audited human changes and fail-closed invalid approval.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D step 4; H §2.3; src/config/registry.ts, src/config/history.ts.

### P14 (backup) — Confirm the backup and restore plan and any export destination.

**Today:** D1 Time Travel primary; separate staging/production, no R2, Google Drive export deferred until owner prepares it; staging restore verification outstanding. No paid/card-required service.

**Why it matters:** Recovery and exports affect availability and privacy. **If changed:** A new backup destination needs secure access, retention and approval.

**Recommendation:** Keep free-tier backup; verify restore and approve any export/retention with privacy review.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** C §5/11; T2; docs/BACKUP.md.

### P15 (C14.9) — Approve the initial historical data import and who may access it.

**Today:** Real subscriber/teacher/old chat inputs requested by roadmap, actual files/quality not confirmed; pilot fictional data only; controlled real staging import remains a separate approval.

**Why it matters:** Imports may expose data or introduce wrong subscriptions and prices. **If changed:** Additional sources require secure validation, mapping and access review.

**Recommendation:** Do not use real records in development; approve minimal dataset, secure transfer and reconciliation separately.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** C §14.9; T8/T13; H §7.


## 4. Advertising, attribution and integrations

### OWN-M01 (Q24/Q25) — Confirm manual advertising spend entry granularity and charged amount.

**Today:** Daily rows for USD and EGP accounts; EGP carries actual charged amount, no account total plus details on same day. These legacy defaults do not require formal approval in register.

**Why it matters:** Prevents double count and wrong ad costs. **If changed:** Monthly or mixed granularity needs new normalization and reporting rules.

**Recommendation:** Keep daily non-overlapping rows; confirm which charged amount the report uses.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q24/Q25/Q26; T12; meta/validation.ts.

### OWN-M02 (phase G) — Approve who enters or adjusts accounting advertising spend.

**Today:** Billing owner/admin only; marketing retains legacy Meta entry access. Signed adjustments need reason, manual bases before API cutover, afterwards only against observed API base.

**Why it matters:** Controls financial corrections without removing marketing workflow. **If changed:** Marketing accounting write access requires reviewed authorization and separation of duties.

**Recommendation:** Keep accounting owner/admin only and clarify legacy versus accounting UI.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D phase G; H phase G; billing/ad-spend.ts.

### OWN-M03 (phase G) — Approve advertising expense recognition and its payable account.

**Today:** Advertising expense category ads (editable active mapping) against expense payable; signed reductions reverse direction; zero observation no journal; separate settlement not implemented.

**Why it matters:** Determines advertising liabilities and profit. **If changed:** Different category, prepaid/card settlement or date basis requires mapping/settlement review.

**Recommendation:** Keep provisional mapping until accountant approves actual charge and settlement process.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D phase G; H phase G; finance.ad_spend_category_code (billing/ad-spend-ledger.ts).

### OWN-M04 (phase G/Q27) — Approve ad-account identity, sync start, reporting timezone and migration from legacy spend.

**Today:** Manual-only unless explicit cutover; one-time nonoverlapping API start; source platform-local day supplied, future Cairo days rejected. Legacy and new spend never added together; no live sync. Read-only token secure linking proposed.

**Why it matters:** Avoids duplicated historical spend and misdated figures. **If changed:** Changing cutover or granularity after entries needs migration/reconciliation review.

**Recommendation:** Approve actual accounts, timezone, single reporting source and historical cutover before linking.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q27/phase G; H phase G; billing/ad-spend.ts.

### OWN-M05 (phase G) — Approve how missing daily API spend and adjustments are monitored.

**Today:** Newer observations record signed difference; explicit zero differs from absent data. Missing selected day flagged; no global missing-day closure block, campaign completeness monitoring pending.

**Why it matters:** Missing spend can make ads appear more profitable. **If changed:** Requiring complete coverage needs bounded monitoring and closure rules.

**Recommendation:** Keep gaps visible; approve expected coverage and reconciliation before relying on reports.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** H phase G; billing/ad-spend-ledger.ts.

### OWN-M06 (C14.12) — Choose which ad gets credit when a family clicks multiple ads.

**Today:** First touch proposed/current architectural rule; later touches retained; owner confirmation open in architecture.

**Why it matters:** Changes campaign acquisition and return-on-ad-spend reports. **If changed:** Last-touch or other policy needs attribution and comparative reporting changes.

**Recommendation:** Keep first-touch primary and retain later touches for analysis unless owner confirms otherwise.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** C §6, §14.12; T phase 3.

### OWN-M07 (C14.7/8) — Approve the official business number and the WhatsApp/Meta connection approach.

**Today:** Two numbers referenced; official number and Coexistence/respond.io choice not confirmed here; CAPI via respond.io Growth or direct unresolved. No live adapter or spend approved.

**Why it matters:** Wrong account or connection can affect consent, costs and attribution. **If changed:** New provider or integration requires secure account setup and policy/price verification.

**Recommendation:** Keep live connections disabled until actual number, account, provider, budget and route approved.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** C §14.7/8; T phases 2/3; H §§3/4.

### OWN-M08 (Q32) — Choose whether verified gateway payments require human approval.

**Today:** Option A human owner/admin review temporary default; attribution of Q32 to المستخدم (ملكيته القانونية غير مثبتة) is unverified / غير موثق/غير متحقق منه. The reported 26 Nov 2026 14:40 mandate is likewise unverified; see DECISIONS.md. Automated option B remains disabled. Provider, fees, currency, settlement, chargebacks and refunds open; no live gateway. No change to the provisional default or authority.

**Why it matters:** Automation can post actual money incorrectly. **If changed:** Option B requires dedicated authority, signed callbacks, reconciliation, dedupe and independent review.

**Recommendation:** Keep option A; no paid service or automated confirmation until separately approved.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D Q32/Q16; H §6; docs/PAYMENT-GATEWAY-EXTENSION.md.

### OWN-M09 (integration cost) — Approve any paid service or card requirement before activation.

**Today:** Free tiers only; no R2, paid fallback or spend. Existing architecture mentions respond.io paid as future owner decision; WhatsApp account-level free allowance and charges unverified.

**Why it matters:** Could create unexpected charges or stop service. **If changed:** Any paid route requires explicit price, budget and owner approval.

**Recommendation:** Keep all spend disabled; verify account-specific terms and fees before activation.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** C §5; T2; H §§3/4/5.


## 5. Academic, CRM, reporting and staff operations

### O01 (C14.1) — Confirm the team roster, roles, staffing and working hours.

**Today:** Six roles exist; actual staff count, teacher count and working schedule not confirmed in architecture.

**Why it matters:** Affects assignment, staffing and escalation. **If changed:** Different coverage needs role/scope and work-hour configuration.

**Recommendation:** Provide actual roster and Cairo working hours before operational rollout.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** C §11/14.1; T2.

### O02 (C14.2/3) — Confirm who books trials, distributes teachers and owns family follow-up.

**Today:** Sales currently have all-family trial scope under the recorded working rule until more sales staff, then own scope; family assignee and coordinator fallback implemented; real post-trial/post-subscription responsibility open.

**Why it matters:** Unclear ownership causes missed follow-ups or excess access. **If changed:** Changing team structure needs role/scope and assignment changes.

**Recommendation:** Name owners at each step and switch sales to own scope when agreed trigger occurs.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** C §14.2/3; T6; tasks/service.ts.

### O03 (T4) — Approve the stage retained when duplicate family cards merge.

**Today:** Farther funnel stage wins; open wins over lost/disqualified; system merge history excluded from conversion counts. Temporary decision.

**Why it matters:** Changes pipeline state and reporting. **If changed:** Different rule needs revised merge history and cache logic.

**Recommendation:** Keep current rule pending owner examples; preserve history.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** T4; pipeline/handlers.ts.

### O04 (T6) — Approve free trial length, eligibility, and repeated or missed-trial approval.

**Today:** Current duration range, no per-child limit; roadmap proposes second trial or rebooking after no-show needs owner/admin approval with recorded reason. Exact eligibility and duration not confirmed.

**Why it matters:** Affects teacher capacity, lead qualification and free service abuse. **If changed:** Requires explicit rules and guards at booking/rebook.

**Recommendation:** Approve fixed eligibility/duration and approval policy before offering repeated trials.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** T6, pre-production checklist; C §14.2; trials/service.ts.

### O05 (T6) — Confirm the deadline to create a trial group link.

**Today:** 12 hours from booking, no later than 60 minutes before trial, immediate task if already due. Delegated pilot defaults.

**Why it matters:** Controls follow-up urgency. **If changed:** Different deadline changes future staff task schedule.

**Recommendation:** Keep 12 hours/60 minutes and once-only task unless operations requires otherwise.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** T6; trials.group_link_deadline_hours, trials.group_link_lead_minutes (trials/keys.ts).

### O06 (T6) — Choose fallback staff assignment for follow-up tasks.

**Today:** Active nonteacher card assignee, then configured active coordinator, otherwise coordinator role. No specific fallback user set here; staff reminders 24h/1h and offer by end of Cairo trial day.

**Why it matters:** Tasks may otherwise be missed. **If changed:** Selecting staff and timing changes routing, not family state.

**Recommendation:** Name active fallback coordinator and confirm staff reminder/offer timing.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** T6; tasks.fallback_coordinator_id (tasks/keys.ts); tasks/handlers.ts.

### O07 (T7) — Approve pause seat-holding duration and warning day.

**Today:** 30 days held, staff reminder on day 23; after hold expiry no seat or automatic return, recheck availability on resume. Provisional settings.

**Why it matters:** Balances family flexibility against teacher availability. **If changed:** Changing duration alters reserved capacity and follow-up dates.

**Recommendation:** Keep 30/23 days provisionally; approve before production.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** T7; subscriptions.pause_hold_days, subscriptions.pause_warning_day (subscriptions/pause-policy.ts).

### O08 (Q28) — Confirm teacher capacity warning, hard block and override authority.

**Today:** Warn at 90% (configurable); intended block at exactly 100% unless owner/admin recorded reason. Current guard blocks increases beyond max; registry 100% block setting not wired for exact boundary. Reason labels: "owner approved", "temporary coverage", "makeup period", "other"; a reason label does not establish actual approval.

**Why it matters:** Prevents overbooking and teacher overload. **If changed:** Changing thresholds or roles needs booking/alert/override changes and boundary tests.

**Recommendation:** Retain roadmap 90/100 and close implementation gap before rollout; approve override reasons.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q28; T7; teachers.capacity_warn_percent (subscriptions/keys.ts); academic.capacity_block_percent (R); subscriptions/booking.ts.

### O09 (T7) — Confirm the forward lesson-generation horizon.

**Today:** 14 days, configurable with 60-day cap in current code. Technical/operational default, not a separate mandatory approval in register.

**Why it matters:** Changes visibility, booking projections and free-tier load. **If changed:** Longer horizon increases generated records and work.

**Recommendation:** Keep 14 days until real staging CPU and schedule workflow are verified.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** T7; subscriptions.lesson_horizon_days (subscriptions/keys.ts, lesson-generation.ts).

### O10 (Q30) — Confirm retention of subscription retry keys.

**Today:** 24 hours in registry, range 1–168; enforcement pending; register approval flag false. Money idempotency stays permanent.

**Why it matters:** Short retention can allow repeat operations after expiry. **If changed:** Changing retention affects duplicate submit/retry behavior and storage.

**Recommendation:** Keep 24 hours as pilot default; test real retries before relying on it.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** D Q30; H §6; subscription.retry_key_retention_hours (R).

### O11 (T7/T10) — Choose whether stopped students or lost hours is the primary churn measure.

**Today:** Hours primary, students secondary; erased hours separate; monthly added/stopped/hours formula documented. Confirmation outstanding.

**Why it matters:** Changes how retention and staffing are interpreted. **If changed:** A different KPI changes report priority and comparisons, not underlying history.

**Recommendation:** Keep hours primary and students secondary unless owner approves change.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** T7/T10; C §12.

### O12 (Q21/Q22) — Confirm conversion and team-report visibility in production.

**Today:** First actual payment only is architectural rule, renewals separate; existing period-entry report can count same family again (gap). No sales team view currently; owner/admin/marketing global; register approval flags false.

**Why it matters:** Miscounts distort marketing results and staff access. **If changed:** Different scope needs server authorization; conversion definition change would alter KPI history.

**Recommendation:** Fix first-payment-only implementation; keep scoped sales access and separate renewal report.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q21/Q22; H §6; C §12; T9/T10.

### O13 (C14.14) — Choose holiday, Ramadan and teacher absence handling for lessons and billing.

**Today:** No confirmed policy on pause, makeup, charge, substitute or reschedule; lesson status and change-party facts exist.

**Why it matters:** Affects family entitlement and payroll. **If changed:** Requires explicit scheduling, fee and teacher compensation rules.

**Recommendation:** Approve examples before automatic charges or salary calculations.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** C §14.14; T7/T9.

### O14 (C14.6) — Approve referral reward and Ramadan offer rules.

**Today:** No reward amount or promotional price confirmed; referral approval workflow and later referral task described.

**Why it matters:** Promotions create financial obligations. **If changed:** Needs explicit reward/eligibility, approval, currency and accounting treatment.

**Recommendation:** Do not activate rewards or offers before exact rules are approved.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** C §14.6; T11, phase 2.

### O15 (C14.15) — Approve the monthly student progress report content, timing and delivery format.

**Today:** Roadmap suggests rating, memorization, completion, teacher notes, staff review and one report per subscription/month; actual fields/day/format open.

**Why it matters:** Student information and staff workload depend on report design. **If changed:** New fields or formats need privacy and workflow review.

**Recommendation:** Keep teacher drafts and staff-reviewed delivery; confirm minimal fields and timing.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** C §6, §14.15; T phase 2.

### O16 (C14.17) — Approve follow-up and referral thresholds.

**Today:** Roadmap defaults 3 family-changed lessons in 30 days, follow-up 1/3/7/14/30 days, satisfaction after 2 weeks; referral repeat interval and good-progress threshold unspecified. Task expansion pending.

**Why it matters:** Changes contact burden and escalation accuracy. **If changed:** Thresholds and interval alter future tasks; no contact for opt-out.

**Recommendation:** Confirm cadence and referral eligibility before automatic contact tasks; no invented interval or score.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** C §6/14.17; T11, phase 2.

### O17 (T3/T7) — Confirm operational labels, qualification and legacy reason mapping where needed.

**Today:** Stable keys with editable displayed labels; the roadmap records 11 stop reasons and package activation. Older 8 stop keys not used in production per roadmap; mapping only if found in real data. Qualification questions and lead criteria documented.

**Why it matters:** Incorrect labels/mapping misclassify leads or churn. **If changed:** Display changes safe; changing keys/history or import mapping needs review.

**Recommendation:** Keep stable keys and confirm actual wording or explicit mapping if legacy records exist.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** T3/T7; C §7; core/labels.ts; families/keys.ts.

### O18 (reporting) — Confirm the minimum sample warning used in ordinary business reports.

**Today:** Below 20 cases shows small-sample warning; not a privacy suppression rule. Architectural default; no separate formal approval requirement.

**Why it matters:** Small samples can mislead business decisions. **If changed:** Changing warning changes presentation, not calculations or AI privacy ceiling.

**Recommendation:** Keep 20-case warning and distinguish from AI disclosure suppression.

**Risk / status:** Low; unconfirmed, owner to confirm.

**Reference:** C §12; T10; reports/service.ts.


## 6. Notifications, live messaging and AI

### N01 (Q33) — Approve family-local quiet hours and midnight handling.

**Today:** 21:00–08:00 local, inclusive start/exclusive end, midnight and DST aware; equal endpoints fail closed. Planner shifts to quiet end or skips if after trial; retry in quiet hours cancels.

**Why it matters:** Protects families from unwanted contact. **If changed:** Different times/equal-endpoint semantics or defer-versus-cancel changes scheduling.

**Recommendation:** Keep current quiet-hours window and conservative cancellation pending owner policy.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q33/N2/N3; H §6; notifications.quiet_hours_start, notifications.quiet_hours_end (R).

### N02 (Q36) — Approve client trial reminder lead times.

**Today:** 24h and 1h, each 1–168 hours; longer strictly greater, booked future trials only. This is separate from staff task reminders.

**Why it matters:** Changes timing and attendance support. **If changed:** Different leads affect future intents; existing intents not rewritten.

**Recommendation:** Keep 24h/1h and explicit ordering.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** D Q36/N2; H §6; notifications.trial_reminder_24h_lead_hours, notifications.trial_reminder_1h_lead_hours (R).

### N03 (Q34) — Confirm how many notification delivery attempts are allowed.

**Today:** 5 attempts, range 1–5; durable leases count even crashes; exhausted/permanent failure dead-letters with admin alert.

**Why it matters:** Prevents infinite retries, duplicate costs and missed messages. **If changed:** Lowering value may exhaust pending records; higher than 5 needs reviewed redesign.

**Recommendation:** Keep 5 with durable idempotency and reconciliation; never retry uncertain external acceptance blindly.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q34/N3; H §1/6; notifications.max_send_attempts (R).

### N04 (Q35) — Confirm the notification retry delay.

**Today:** 5-minute base, range 1–60, exponential delay capped at 60 minutes.

**Why it matters:** Balances delivery speed against rate and duplicate risk. **If changed:** Different delays affect retry timing, not expiry eligibility.

**Recommendation:** Keep 5-minute base and 60-minute cap pending provider review.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** D Q35/N3; H §6; notifications.retry_backoff_base_minutes (R).

### N05 (Q37) — Choose late-reminder and outage recovery policy and language fallback.

**Today:** No late planning grace; dispatch before trial/expiry may be later than schedule, max lateness open. Missing timezone or unsupported/missing language skips; Arabic/English only, no fallback selected.

**Why it matters:** Avoids stale or incomprehensible messages. **If changed:** A grace/fallback policy requires consent and planner/dispatch changes.

**Recommendation:** Keep no fallback and no late planning; approve maximum dispatch lateness before live use.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** D Q37/N2/N3; H §6; tasks/notification-planner.ts, notification-delivery.ts.

### N06 (N2/N3) — Approve same-time rebooking and reminder channel selection.

**Today:** Same-start replacement suppresses new reminders even if old intent missing; changed start can create new intents. Explicit WhatsApp or email, no automatic fan-out/fallback; 15-minute planning window, 5-minute cadence, 25 batches, 2-minute lease, admin alerts.

**Why it matters:** Avoids duplicate contact but may omit a useful reminder. **If changed:** Changing rebooking behavior/channel/alerts requires new dedupe and eligibility rules.

**Recommendation:** Keep no fan-out and conservative dedupe; confirm same-start behavior and staff alert owner.

**Risk / status:** Medium; unconfirmed, owner to confirm.

**Reference:** D N2/N3; H §1/6; tasks/notification-enqueue.ts, notification-delivery.ts.

### N07 (N3.5) — Approve the live notification adapter, consent, templates and switch-on process.

**Today:** Fake only for simulation; live off, needs authenticated current owner approval, registered nonfake provider, number/channel, utility templates, secret-only credentials and health/reconciliation. Approval reference syntax alone not authorization.

**Why it matters:** Actual sends may expose data, cost money or violate provider rules. **If changed:** A new provider requires implementation, verified eligibility and safe idempotency.

**Recommendation:** Keep live off until owner/legal/provider review; no real test messages or fake draining production.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D N3.5; H §§3/4; tasks/notification-adapters.ts.

### N08 (messaging) — Approve message template classification, opt-out and contact-window policy for live use.

**Today:** The pilot only plans and accepts the two utility trial reminder intent kinds, for any country; migration 0027 requires the template key to equal one of those kinds. The planner/delivery interfaces do not classify marketing templates or test a recipient's +1 prefix; no live sender is wired. The architecture requires a future sender to block every marketing template to any +1 number (CLAUDE.md §10, WhatsApp restriction; TASKS.md phase 2), a deliberately broader internal rule than the US-specific external policy described in H §4. Do not claim this prefix guard, the 24h/72h windows or actual template approval are implemented. Existing intent eligibility checks opt-out; no automatic re-consent. Actual provider rules must be rechecked.

**Superseded in relevant part 2026-11-27:** Previous wording, “+1 marketing template prohibition, applicable 24h/72h windows,” mixed the required future sender policy with present implementation. No change to the architectural +1 rule.

**Why it matters:** Violations can harm customers and block account. **If changed:** Additional campaigns/channels require approved consent, template and dedupe controls.

**Recommendation:** Keep opt-out and conservative utility-only limits; approve wording and review actual provider policies before live sends.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** C §10, WhatsApp restriction; T phase 2; H §§3/4; tasks/notification-planner.ts, notification-enqueue.ts, notification-delivery.ts, notification-adapters.ts; migration 0027; src/worker/modules.ts.

### N09 (AI-A0) — Approve the AI field-access and staff privacy policy.

**Today:** Read-only, disabled; first-name-only projection, phones/emails/secrets/personal notes denied, counts/hours/revenue and separate staff/teacher pay/performance aggregate-only; report period full. No access above actual permission.

**Why it matters:** Prevents unauthorized personal disclosure. **If changed:** Expanding fields requires new approved policy, legal review and trusted projection, not prompt instructions.

**Recommendation:** Keep aggregate-first, hard denials and least privilege; no autonomous actions or direct sends.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D AI-A0; H §5; assistant/field-policy.ts, access-policy.ts.

### N10 (AI-A0) — Approve the minimum aggregate group size and anti-differencing rule.

**Today:** 5 distinct canonical privacy units; nonidentical overlapping cells denied, exact trusted repeat/disjoint cells allowed. Durable cumulative disclosure ledger not built; no anonymity guarantee.

**Why it matters:** Repeated queries may expose a person despite group size. **If changed:** Relaxation or threshold changes need privacy review, complementary suppression and durable concurrent release controls.

**Recommendation:** Keep strict rule in pilot; no real-data AI until reviewed disclosure ledger and approved report families exist.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D AI-A0; H §5; assistant/field-policy.ts, access-policy.ts.

### N11 (AI provider) — Approve AI provider, model, costs, usage limit and legal processing terms.

**Today:** Workers AI documented free default, 10,000 neurons/day architecture limit; model and provider settings proposed, no live AI processing or approved provider contract. Actual location, transfers, retention, training, subprocessors and consent open.

**Why it matters:** Model use may disclose protected data or incur charges. **If changed:** Provider or quota changes need verified processing terms, atomic limits, kill switch and audit.

**Recommendation:** Keep disabled until lawyer and owner approve provider, purpose and free cap; no paid fallback.

**Risk / status:** Critical; unconfirmed, owner to confirm.

**Reference:** D AI-A0; C §5/10; T phase 2; H §5.

### N12 (AI audit) — Approve AI question, context and output retention and staff access.

**Today:** Sanitized minimal audit proposed, report IDs and safe status/usage only; no raw personal prompts/results in general logs. Staff assistant read-only scoped, family-facing drafts require human approval. Exact retention not selected.

**Why it matters:** AI history can expose personal information across users. **If changed:** Changes require isolated storage, deletion/merge handling and approved retention.

**Recommendation:** Keep minimal sanitized audit and explicit human review; approve retention and access before real use.

**Risk / status:** High; unconfirmed, owner to confirm.

**Reference:** H §5; D AI-A0; C §10.


## Reconciliation notes and remaining uncertainty

- D Q17 (task permissions), Q19 (stage compare-and-set), Q20 (structured import conflicts), Q26 (avoid double count), and Q29 (hide unauthorized currency) are fixed technical/security work, not owner-selectable defaults; see O02, OWN-M01 and P06 for related owner scope decisions. D Q9, Q21, Q22, Q24, Q25, Q28, Q30 and Q31 have no mandatory production approval in the original register; they remain visible above because the defaults or integration gaps matter. Q1–Q37 are accounted for, including technical exclusions. C section 14 questions are cross-referenced rather than renumbered.
- Existing architecture and implemented rules recorded in this checklist: twelve sellable packages and stable stop keys; teacher own availability, coordinator availability-only, owner/admin profile and wage management; sales all-family trial access until more staff; owner-specific discount authority distinct from the admin cap; direct recording restricted to human owner/admin (not sales or tokens). The numerical caps, actual pricing, remaining scopes and production implementation are still listed where not confirmed. The no-paid-services rule remains in force.
- The original register and some earlier handoff sections predate accounting phases C–H. The later phase description and inspected code take precedence for current behavior (credit lots now exist but overpayment is blocked; refunds are still disabled by default; direct payment service remains restricted; legacy immutability draft is not a complete guard; actual period correction rules differ by source). No attempt is made to resolve unresolved commercial conflicts by inventing prices or rules.
- Some operational settings are service-local, not in the 15-key central registry. The catalog, discount, credit-note, refund and ad-spend keys need an audited settings path before production. Current code checks are not proof that a live setting is approved. For planned features without a key or policy, the file/roadmap reference is given instead.
- This is a source-grounded checklist, not a claim that every runtime branch or future integration has been inspected. New settings, live database overrides, final external provider terms, actual accounts/rates, legal retention periods and independent reviews must be reconciled before production. Where a value is unknown, it remains open. No live service was used or approved.

## Technical proposals (2026-11-27; proposal by engineer and ChatGPT, unconfirmed by owner)

These recorded technical decisions concern pilot implementation only (proposal by engineer and ChatGPT, unconfirmed by owner); they do not approve open commercial/privacy policies, live data, deployment or production readiness.

| Finding | Decision / status | Reason and scope | Acceptance reference |
|---|---|---|---|
| AUD-011 | proposal by engineer and ChatGPT, unconfirmed by owner: retain keyset pagination in pages of 100 IDs with a stable cursor, rather than a terminal size conflict. | Privacy erasure must complete even when more than 500 targets exist. Process every page; retries must be safe, and source erasure must not clear targets before their audit redaction. Concurrency conflicts remain retryable; never treat partial erasure as complete. Current billing handler restarts on retry, with range/tail guards. AUD-011b remains open: shared audit-row pagination and durable job continuation for extreme volumes require separate integration work. | `test/accounting-aud-011.test.ts` (501 targets, retry, late merge, unchanged financial facts); no new runtime change in this decision entry. |
| AUD-010 | Technical clarification: the aggregate ancestor reconciliation guard is applicable only to returned/replacement draft issuance with allowed overlapping ancestors. | Ordinary direct issuance retains its existing no-overlap check. Ordinary new drafts cannot use the ancestor exception; no aggregate reconciliation of unrelated invoices is implied. The bounded overlap preflight and commit-time overlap predicates are unchanged. | `test/accounting-aud-010.test.ts` (500/501, legitimate replacement, late overlap race); no new runtime change. |

Recorded in the accounting-fixes continuation, 2026-11-27; proposal by engineer and ChatGPT, unconfirmed by owner. Money logic reviewed by ChatGPT only, not an independent human review.

### Round 2 — finance screen integration decisions (technical only)

proposal by engineer and ChatGPT, unconfirmed by owner. Source: the engineer's reported decisions supplied by المستخدم (ملكيته القانونية غير مثبتة); recorded for integration, not legal-owner sign-off. Money logic reviewed by ChatGPT only, not an independent human review. See [INTEGRATION-HANDOFF.md](INTEGRATION-HANDOFF.md), الجولة 2, and the pinned API requests at 48719200f28b8a22e767dfe928b3b89e9c2290a8. No new permission, policy approval, production authorization or deployed route is implied.

| Technical item | Decision | Status |
|---|---|---|
| General expense routes | EXP-01..06 use the existing billing.recordPayment route key and live human owner/admin ledgerAuth. payroll.manage is reserved for payroll; no new permission key or sales/marketing expansion. | proposal by engineer and ChatGPT, unconfirmed by owner |
| Manual ad spend | Owner-role only under the current effective intersection of adSpend.read, adSpend.manage, billing.recordPayment and ledgerAuth. Do not alter the separate Meta route grant or treat the system role as a legal owner approval. | proposal by engineer and ChatGPT, unconfirmed by owner |
| Teacher-own payroll | GET /billing/payroll/mine requires a dedicated narrow service with payroll.read own; resolve the authenticated linked teacher and filter teacher_id plus allowed states in SQL before cursor selection/pagination. No reuse of administrative readPayroll or client-side filtering as authorization. | proposal by engineer and ChatGPT, unconfirmed by owner |
| Finance handler authorization | Enforce ledgerAuth inside every administrative finance handler (including reads), with real route grants, role, active human actor, transaction identity and service guards. The dedicated teacher-own service uses its separate scoped authorization; do not force it through administrative ledgerAuth or invent an admin principal. | proposal by engineer and ChatGPT, unconfirmed by owner |

## Owner sign-off record (blank)

Record one decision at a time: ID; approved exact value or rejected alternative; environment/scope; owner/date; accountant or lawyer evidence where applicable; implementation and verification reference. Until recorded, the item retains the label **unconfirmed, owner to confirm**.

## Open accounting follow-ups — S2 relays 159–161b (unconfirmed by owner)

**اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك.** relayed reviewer run, not independently verified by the engineer; scratch copy of `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data. See [reported evidence](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#61434-reports-vs-direct-sql-at-scale--s2-relay-161-run). No choice made.

| Open item | Evidence and options | Status |
|---|---|---|
| Paid payroll/expense wrong payee or amount | 159 [run]: no supported correction after any payment; retain restriction or design audited correction lifecycle. 159b/187/187b [run]: late void can produce negative current-period expense; clock before posting or today's locked month prevents void; late payment in locked payment_date refused, confirmation may defer with explicit reason. Report note/deferral policy proposed only. | Unconfirmed by owner |
| Stranded balance/credit lot after family erasure | 160 [run]: retained history, credit/invoice read and new receipt rejected; [inferred] outstanding or unused credit may be stranded. Tie to retention and lot expiry/unapply; decide authorized, minimal-data settlement/read lifecycle. | Unconfirmed by owner |
| Cash-correction reversal and revenue | 161 reported source-oracle consistency; cash_correction does not lower revenue [inferred policy candidate]. Keep rule or approve another recognition treatment with accountant. | Unconfirmed by owner |
| report 500-line cap, no paging — RELEASE-BLOCKER CANDIDATE | 161b [run]: month/as_of failures on synthetic load, no narrower equivalent cumulative balance. Determine scalable complete report contract, measure real volume and D1 cost, or restrict report availability. Candidate, not decided; never truncate or show zero. | Unconfirmed by owner |

## Open accounting follow-ups — S2 relays 165–173 (unconfirmed by owner)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch copy of accounting-review-11 `cb78df75066c6f5c4e86beb7d6cebb5a0c878b49`; fake data; internal consistency, not owner-approved accounting policy. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. No raw logs or rerun by this editor. [Parts 165–173](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#61436-failed-background-events--s2-relay-part-165-q4).

| Open item | Reported evidence and choices | Status |
|---|---|---|
| Background event recovery (Q4) | 165/212/212b/218 [run]: ordinary scheduler excludes failed/5, one alert per dead event, no normal reset/backoff; one poison does not stop others; 50+ older failures delay about five cron runs. 253/257 [run] stale failure can revive failed/5, ten attempts and one alert in real billing-handler scratch model; terminal event can strand money rows. No supported manual retry [read]; decide recovery, stale lease fencing and non-DB idempotency. | Unconfirmed by owner |
| Credit note status/overdue (Q12/Q13) | 166/208 [run]: paid with zero payments and no overdue marker; partial with remaining 600 still flagged by status/date; tested credit view has no reason field, other list not run. Decide display and amount-based eligibility. | Unconfirmed by owner |
| Credit application message (Q15) | 167: same conflict for three limit cases; decide whether scope-safe distinction is needed. | Unconfirmed by owner |
| Managed refund and payment corrections (Q19) | 168 intended route and generic message; duplicate-request similarity is a relayed claim, no comparison run. 169/186b exact four reversal blockers: legacy invoice leg, confirmed credit note, applied credit, refunded payment. 192/192b [read+run]: any recorded refund, even one minor unit, permanently blocks reversal in the current app; approval alone does not, full-amount refund not run. Decide correction lifecycle and message, no choice. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. [Evidence §6.14.55](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#61455-part-192192b--a-refunded-payment-cannot-be-reversed-readrun). | Unconfirmed by owner |
| Closed periods and subsequent cumulative reports (Q14) | 170/174/185/186 [run]: legacy refund defers only via backfill after source-OFF recording; source-ON direct legacy and credit-kind in closed month refuse. First open month first day <= clock day required, else same error as payment. 174 br2 and 186 CA-1 replay with original/intervening/deferral-month reopen/close unchanged (18 calls in 186). 172/182/185/186 CA-2 [run]: cumulative balances moved in 55 steps (71 month-moves) in first 720-step campaign, 35 steps in second; own closed-month windows unchanged. SQLite only. Decide later-period guard, first-open-day rule or closing snapshot policy; no choice. [inferred] posting month <= moved closed month per reviewer parse. [Parts 182/183](PRIVACY-QUERY-ROUTES-PROBE-LIST.md#61448-part-182--richer-randomized-closed-month-run-run). 193/193b [run]: in-between February reopen, one posting family and three unchanged bystanders per currency; refund deferral stays Mar 1, March window unchanged. Per-family numbers are reviewer SQL, not a product view; no family axis in readLedgerReport [read]. Decide whether a per-family ledger view is needed; no choice. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. | Unconfirmed by owner |
| Stale credit-note draft after reversal | 173: confirm-time split changes; decide review/refresh or keep current behavior. | Unconfirmed by owner |

## Owner decision follow-up — Parts 194–218 (unconfirmed by owner)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

| Item | Evidence / open decision |
|---|---|
| 1/6 invalid legacy sources | 207 [run] USD/EGP invalid_source, global close blocked; same-family refund refusal, other family succeeds; no remediation chosen. |
| 2 overdue | 210 [read+run] planner works, not wired; grace default 7/range 0..30 repository label is not owner approval; 208 partial status/date rule; decide before wiring. |
| 4/5 mixed operations and outbox | 194 and 205 [run] samples, no closed-window drift; one alert per dead event 212/212b; one poison does not stall, 50+ older failures delay about five cron runs. 218 lease may rerun body; non-DB effects require idempotency. No policy selected. |
| 8 credit expiry | 209 [run] 300→200→100→0 over ten simulated years; [read] no expiry column; decide expiry/unapply. |
| 12/13 credit note / overdue | 208 [run] paid no payment/no overdue marker; reason explanation not confirmed (no reason field in tested view); partial flagged by status/date, not amount; choose policy. |
| 14 periods | 193/203/204 [run] family SQL check, deferral replay, invoice back-dating; 194/205 smoke; 213 shared refusal includes expense/payroll confirm with late_expense/late_salary (15+18 in 194), payments in locked month refused separately. No closing snapshot or reopen policy chosen. |
| Catalog / privacy | 191 equal 9/12; 206/219 [run] 17 cases x 3 statuses (cancelled, confirmed, voided) with other triggers removed; real confirm/void service path not run in isolated probe; actual migration not proven. 230/231 separate simulated legacy service/reader coverage, raw v1 retained. |
| Concurrency | 217 [run] modelled stale-read SQLite interleaving, not D1 or real parallel; no general guarantee. |

## Owner decision follow-up — Parts 219–243 (unconfirmed by owner)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fake data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

| Open item | Relayed findings and decision boundary |
|---|---|
| Legacy invalid-source / DD-O7 | 220/226/242 [run] family-wide block across invoices and raw 2–3 hops, soft-delete does not clear; real merge widens to target book. Global close block separate (207); raw removal is not approved remediation. Decide historical treatment. |
| Expense metadata / retention | 219 isolated 17 x 3 status cases; 222 fixed catalog max 22 and 500/501 boundary; 230/231 simulated v1 raw text and receipt remain, sampled service readers hide them. 232 payroll legacy reason code visible in history. No HTTP/backup privacy assurance; retention after erasure undecided. |
| Periods and date messages | 221/229 [run] Cairo midnight payroll posting, runtime timezone data; payment before posting date gives generic unavailable text. 234 proposed invoice→payment→refund backfill before first close; no ordering policy approved. |
| Retry UX / races | 224/225/228/233/234/238/240 [run] modelled stale-read interleaving on SQLite, not D1, not real parallel; up to six writers in selected cases; payments may reject despite sufficient room, no general guarantee. Decide retry UX, not relaxed guards. |
| Outbox | 227/239 [run] sibling handlers and child events proceed, failing event retries, one alert per terminal failure, no duplicate checked DB effect. Non-DB idempotency and recovery unresolved. |
| Merge / reversal / drafts | 235/241/242/243 [run] real ownership moves, separate currencies and period guards, pending requests and drafts moved, same-period draft loser stays open at confirmation conflict; 251 [run] cancel/new draft cleanup, 261/270 closed-period variants, no guided UI path [inferred]. 259 sequential stale-stamp calls [run], true parallel merge still untested. Decide conflict handling. |

## Owner decision follow-up — Parts 247–271 (unconfirmed by owner)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

| Open item | Relayed finding / decision boundary |
|---|---|
| Terminal billing merge event / recovery | 256/265 [run] pre-move operations fail closed, no partial move in tested payment-update failure (not D1; failure at end of batch not run), recovery before terminal failure. 257 [run] dead event revival, ten failing calls and one alert; after final failure and cause removal no requeue, rows stranded on merged family. No supported manual retry [read]. Decide recovery and stale lease fencing; no repair authorized. |
| Merge and refund continuity | 247 [run] existing refund authorization remains usable after ownership moves; reversal either order succeeds. 266 [run] existing authorization recording refused pre-move; same key books once after move. 267/272 [run] merge ran at cron 6 (+36 min on the test clock, 6-min spacing assumed) behind 55 older poison, cron 1 behind later-dated poison; not production measurement. Truly overlapping stale authorization not run. |
| Audit and anonymized requests | 250 [run] per-table move audit, no individual row IDs; payments audit not run. 252/253 pending request after anonymization remains pending and unconfirmable; cleanup not run. Decide traceability and cleanup. |
| Draft collision / UI | 251 [run] cancel then new draft supported; 261 closed-period loser may defer; 270 no eligible day generic invoice conflict, cancellation works. Propose specific message and guided path; no decision. |
| Period races and currency | 254/258/259 modelled, not D1; SC5 mechanism not fully explained, not real parallel. 260 partial mixed-family reversal/credit note; 269 [run] mixed-family merged refunds and cash_correction per currency; credit lots/refunds across double merge later [run] inline 283; held path not run in 283; 307 later covers held double-merge reversals. |
| Privacy and remaining coverage | 262/271 note markers absent from tested audit/events/tasks etc except own live row; failing merge alert event ID only, payload two family IDs. Other event types not scanned. 248/249 ranked gaps remain, real D1/real kill priority. |

## Owner decision follow-up — Parts 266–278 (unconfirmed by owner)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

| Open item | Relayed findings / decision boundary |
|---|---|
| Outbox ordering and alert flood | 267/272 [read+run] 50 oldest eligible events, no type filter or priority; 55 older poison -> 50 alerts on cron 5, merge ran at cron 6 (+36 min on the test clock, 6-min spacing assumed); later poison -> merge cron 1. Other types similarly delayed [inferred]. Fairness and alert flood undecided. |
| Reopen and deferred refund | 268/273 [run] modelled, not D1; reopen first stale backfill refuses, reverse order backfill defers to Feb 1 then reopen succeeds; reconcile 0, replay idempotent. Whether to move refund back undecided. |
| Merge-window wording and correction | 266 [run] existing refund recording fails closed, same key works after move; 274/276 [run] reversal/credit operations use differing unavailable/conflict messages, not merge-in-progress text. The "reviewed correction" path not found; decide messages and review correction lifecycle, no policy selected. |
| Mixed-currency and chain | 269 [run] merged mixed-currency refund/cash_correction separated; 275 chain A→C→D confirmed by re-read, credit lots/refunds across double merge later [run] inline 283; held path not run in 283; 307 later covers held double-merge reversals. |
| Event privacy | 277 [run] long fake payload text only in events in tested fixture, alert title event ID; 300 [run] real anonymize redacts scoped last_error; no real throw carrying personal text reported; 337 residual jobs.error retention. Decide retention/error sanitization; other handler types untested. |
| Coverage scope | 278 [run] reviewer-reported identical EGP reruns 265/266/273/259/270/261, logs not seen. No money 267/272/277; At 278 EGP not run 256/257/258/268/271/274/276; 287 later reports first five identical, 274/276 not clean reruns. |

## Owner decision follow-up — Parts 283–298 (unconfirmed by owner)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. No owner choice.

| Open item | Relayed finding / decision boundary |
|---|---|
| Closed-month ownership | 285/291 [run] close/merge coexist in modelled sample; reason [inferred], no per-family closed-month report diff. Decide whether closed-month ownership may change. |
| Audit and double merge | 283 [run] inline chain credit/refunds per currency; original-payment reversal/held chain not run in 283; held double-merge reversals later reported in 307. 286 payment audit cannot identify individual moved payment; decide traceability detail. |
| Dead auxiliary events | 284 [run] invoice/payment committed, terminal alerts; reconcile two issues and close refused but cause unverified. Do not attribute close refusal to dead events. |
| Currency | 287 reported identical reruns of eleven enumerated parts; 274/276 mixed fixtures USD operations only, no clean EGP reruns. 288 AC-25..30 USD-only. |
| Security remediation review | 292–298 relays: atomic last-owner and version invariant, strict user status validation, throttling/lockout recovery tradeoff, token lifetime, error sanitization/erasure, field normalization, lease fencing. Prioritize review of owner integrity and lease completion. No remediation implemented or policy selected. |

## Owner policy follow-up — Parts 299–344 (undecided)

Evidence: relayed reviewer run, not independently verified by the engineer; scratch, fictional data, modelled, not D1, single isolate. Proposal by the engineer and ChatGPT, unconfirmed by the owner. اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك. Money logic reviewed by ChatGPT only, not an independent human review. Ahmed (the user, not a legal owner). ChatGPT mentions are unverified, not approvals; registry "approval: true, decision Q3" is a repo label, not Ahmed's approval.

| Owner question | Current evidence / boundary | Status |
|---|---|---|
| Payroll, credit-note and invoice separation of duties | 315 and subsequent reviewer relay: same admin/owner account can create and confirm payroll, credit notes and invoices; no created_by comparison reported. 327/328/341 credit-note feasibility only; separate account does not prove separate human. | owner policy, undecided |
| Refund authorization balance reservation | 324 [run] authorization does not reserve balance; DB guards refused over-refund in sample. | owner policy, undecided |
| Closed-month repair | 326/343 [run] reopen then backfill can repair legacy invoice, changes closed-month figures; no policy selected. | owner policy, undecided |
| Per-family closed-month snapshot | 303/331 [run] family-blind ledger reports unchanged, per-family live lists move retroactively after merge. | owner policy, undecided |
| Erasure residual jobs.error | 337 [run] residual name/email/national-format phone after anonymize; scoped family-ID/E.164 removal; audit clean in sample. | owner policy, undecided |
| Login burst status | 329/342 feasibility only; 409 versus 429 mapping and lockout/recovery tradeoff unresolved. | owner policy, undecided |

## Owner policy follow-up — Parts 345–394

Evidence: relayed reviewer run, not independently verified by the engineer; modelled, not D1, single isolate, fake data. proposal by the engineer and ChatGPT, unconfirmed by the owner. Money logic reviewed by ChatGPT only, not an independent human review.

| Owner question | Relayed findings / decision boundary | Status |
|---|---|---|
| Sales role matrix | 381: six sales routes narrowed by service layer relative to ROLE_GRANTS; align matrix and behavior, without widening access by assumption. | owner policy, undecided |
| Open trial_offer task | 383: first subscription converts trial but task remains open. Decide closure behavior. | owner policy, undecided |
| Final attendance and correction | 394 relay: attendance final once set, no correction route reported; offer without teacher report accepted. Decide correction and report prerequisite. | owner policy, undecided |
| Unposted invoice and payment re-dating | 355: payment accepted against unposted legacy invoice; after reopen/backfill deferred payment stays next month. Decide eligibility and whether repair re-dates payment. | owner policy, undecided |
| Refund HTTP/UI and window wording | 367 service only; 345/346/356/358/363/364/372 clarify post-move execution and operation-specific refusal. Decide intended route/UI and specific pre-move message. | owner policy, undecided |
| Import lifecycle, exports and suspended-teacher workflow | 382 duplicate open import sessions, 200 with failed rows; 386 export permissions unused, list cap; 368/377 suspension leaves live lessons, reassign task safeguard. Decide cleanup/status, pagination/export and reassignment. | owner policy, undecided |

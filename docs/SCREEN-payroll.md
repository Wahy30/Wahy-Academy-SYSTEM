# Manual payroll screen — proposed integration

Status: UI pilot only; technical decision, owner unconfirmed. Money logic reviewed by ChatGPT only, not an independent human review. Fictional data only; no merge, deploy, paid service or source activation. UI base 6fc2e210a49883aa9431d96d7a1e307e6c340f14; service reference cb78df75066c6f5c4e86beb7d6cebb5a0c878b49. The payroll service files are absent from the UI base, present on the accounting reference. No backend files are copied. The proposed endpoints below are unavailable today; Claude Code owns all route registration, module wiring, contracts, permissions, dispatcher and jobs integration.

## Decisions

Each decision below: agreed by engineer, ChatGPT and Main; unconfirmed by owner.

- Manual payroll entry only: create, revise, cancel draft, separate confirm, read-only list/detail with paid and remaining amounts. No automatic rate or hours calculation.
- Existing payroll.read all for administrative list/detail; payroll.manage all for writes (human owner/admin only); payroll.read own for the separate teacher-own list. No new permission key now; a separate confirm key may be considered later. No policy approval or production permission inferred.
- Closed period blocks confirm; deferred posting is a later stage. Overlap with a nonvoided confirmed document for the same teacher is rejected at confirm, including touching inclusive endpoints; display the actual conflicting period dates only. Never invent conflict dates.
- Stable UUID per create attempt; same normalized facts reuse the key on retry, new key only after actual changed facts; pending buttons and synchronous mutation lock prevent duplicate submit. Uncertain writes require explicit exact retry; do not modify or submit new facts while uncertain.
- Teacher-own is a separate read-only view, never manage, no other teacher's rows. Server must resolve the active authenticated teacher linkage and enforce own scope before returning data; client also validates returned teacher ID against GET /teachers/me. Show confirmed/voided own documents only, no drafts, journal lines, other actor details or raw identifiers in the own view.
- Existing Teachers API supplies teacher names; missing name is "غير متاح", not an ID. Existing guardPayrollTeacher checks nondeleted teacher, not active flag; inactive but nondeleted teachers can have historical compensation, flagged in selector. No policy change.
- Cairo period end is the natural posting date; no separate editable posting date in create/revise. Period end cannot be future, start must be no later than end. Each entry has one explicit USD/EGP currency, positive safe-integer minor units, exact decimal input, no negative zero, no cross-currency sum.

## Proposed HTTP contract

Paths are relative to existing api() helper; it adds /api. Authenticated same-origin session. The shapes are proposed UI projections, not existing contract exports. Existing teacher list GET /teachers and own GET /teachers/me remain unchanged. Use current API error envelope and fixed codes, no raw exception text.

| Method/path | Permission | Request | Response / service mapping |
|---|---|---|---|
| GET /billing/payroll | payroll.read all, human owner/admin | limit=25, optional ULID cursor | {rows: PayrollRow[], next_cursor: string|null}; new bounded state-list projection, readPayrollByPeriod is a GL movement report, not this list |
| GET /billing/payroll/:id | payroll.read all, human owner/admin | ULID path | {row: PayrollRow, confirmation_block: ConfirmBlock|null}; readPayrollDraft/readPayroll, balance projection; new read-only eligibility projection |
| GET /billing/payroll/mine | payroll.read own, teacher only | limit=25, optional cursor | same page shape but confirmed/voided own rows only; new narrow service, not direct readPayroll or readPayrollDraft (both call ledgerAuth) |
| GET /billing/payroll/categories | payroll.manage all, human owner/admin | none | {rows:[{code,label}]} max 500, active latest expense categories with active expense-account mapping; new read projection matching expenseCategory and ledger-catalog, no write or settings.manage grant |
| POST /billing/payroll | payroll.manage all, human owner/admin | {payroll:PayrollFacts,idempotency_key:UUIDv4} | {payroll_id,version:1}; createPayroll, guardPayrollTeacher, expenseCategory |
| PATCH /billing/payroll/:id | payroll.manage all, human owner/admin | {payroll_id,expected_version,payroll:PayrollFacts} | {payroll_id,version}; revisePayroll (unchanged facts same version, changed facts +1) |
| POST /billing/payroll/:id/confirm | payroll.manage all, human owner/admin | {payroll_id,expected_version,deferral_reason:null} | {payroll_id,version,journal_id}; confirmPayroll, guardPayrollTeacher, active payroll_accrual, period and overlap guards |
| POST /billing/payroll/:id/cancel | payroll.manage all, human owner/admin | {payroll_id,expected_version,reason_code} | {payroll_id,version}; cancelPayroll, draft only; allowed correction/duplicate/incorrect_calculation/retired_category |

PayrollFacts = {teacher_id,category_code,period_start,period_end,amount,currency}; dates canonical YYYY-MM-DD, amount positive safe integer minor units, currency USD or EGP. PayrollRow extends facts with payroll_id, version (positive integer), status (draft/confirmed/cancelled/voided), posting_date (null for draft/cancelled), category_label (string or null), paid_amount and outstanding (nonnegative minor units or null if unavailable). Only actual readPayroll balance values may populate amounts, never a fake zero. For nonconfirmed states the service's not_payable balance is not outstanding money. Confirmation creates an accrual, not a payment: Dr expense / Cr salary_payable. Cancellation adds draft history only. For confirmed rows no edit controls.

ConfirmBlock = null (no known current block), {kind:'closed_period'} or {kind:'overlap',period_start,period_end}. This is a proposed safe read-only projection for a draft, not returned by the current service. Claude Code must implement the same Cairo lock and overlap predicates as confirmPayroll; check on detail read and after conflict. It must never disclose another teacher or IDs in a conflict. If both conditions apply, a closed period may take precedence. A concurrent conflict after preview is not approval: confirmPayroll rechecks in the transaction; UI reloads detail and displays the actual block if supplied, otherwise a generic conflict. Without a valid detail projection no confirm is enabled. No raw error messages parsed. Path and body IDs must match. Static /mine and /categories routes must precede dynamic /:id. Own service must derive teacher identity server-side, use scoped query, and not expose draft history or accounting journals. All read projections must be bounded and authorized.

Important integration gap: current ledgerAuth requires billing.recordPayment and a human owner/admin, including readPayroll and readPayrollDraft. New payroll routes must additionally enforce payroll.read/manage as appropriate; Claude Code must reconcile the service authorization and dedicated own projection without broadening authorization or fabricating a principal. Existing owner/admin grants satisfy both in the current matrix. UI never grants billing.recordPayment or changes permission declarations.

Error contract: validation (400, malformed/invalid date/amount/reason), unauthorized (401, existing session handling), forbidden (403, missing grant/actor), not_found (404, missing/unavailable route or scoped record), conflict (409, stale version, closed period, overlap, inactive source, missing teacher/category, reconciliation); csrf/rate_limited/internal per existing api. No guessed success. Missing route, forbidden or network failure produces unavailable state, not empty list or zero. Uncertain write response remains locked to same attempt until explicit retry; session/navigation loss can lose in-memory key, so reload/reconcile before creating another draft; durable cross-session recovery is not implemented.

## Not in this screen

- recordPayrollPayment (separate cash settlement, partial/full, idempotent, no overpayment, same currency, date at/after accrual and open period); display paid/outstanding only.
- voidPayroll (unpaid confirmed document only; reverses original journal in current open Cairo period); no paid-document correction invented.
- Deferred posting (late_salary), automatic rate/hour calculation, category administration, export, teacher erasure, live integration, production use. Existing source flags remain unchanged.

## Test status

UI fake fetch tests in src/web/__tests__/payroll.test.tsx; no backend endpoint or production data involved. Tests authored for engineer execution, not run by ChatGPT. Typecheck, web suite, actual browser layout and route integration remain unverified. Acceptance: role/grant isolation, exact minor amounts, no future or invalid period, safe missing/empty/loading/error states, confirm preview, stale/closed/overlap behavior, same-key retry, no duplicate submit. The proposed read-only eligibility projection and dedicated own service remain integration prerequisites.

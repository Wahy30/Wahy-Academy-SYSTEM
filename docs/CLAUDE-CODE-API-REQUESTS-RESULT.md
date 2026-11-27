# Finance routes — integration result (pilot)

**Status:** pilot branch `pilot/claude-finance-routes-1` off `pilot/accounting-review-11` (cb78df75). Technical decision, owner unconfirmed. No merge, no deploy, no real data (tests use fictional fixtures), no paid service, no billing/credit settings touched. Spec: `docs/CLAUDE-CODE-API-REQUESTS.md` @ `pilot/docs-api-requests-1` (24e97e89) + two user addenda.

## Route table (22/22 registered)

| ID | Route | Route key | Gate | Done |
|---|---|---|---|---|
| INV-01 | GET /billing/invoice-discount-policy | billing.recordPayment | I | ✅ |
| INV-02 | POST /billing/invoice-drafts | billing.recordPayment | I | ✅ (+ required `idempotency_key`, see D2) |
| INV-03 | GET /billing/invoice-drafts/:id | billing.recordPayment | I | ✅ |
| INV-04 | POST /billing/invoice-drafts/:id/revise | billing.recordPayment | I | ✅ |
| INV-05 | POST /billing/invoice-drafts/:id/cancel | billing.recordPayment | I | ✅ |
| INV-06 | POST /billing/invoice-drafts/:id/confirm | billing.recordPayment | I | ✅ |
| EXP-01 | GET /billing/expense-categories | billing.recordPayment (addendum 1) | E | ✅ |
| EXP-02 | POST /billing/expenses | billing.recordPayment | E | ✅ |
| EXP-03 | GET /billing/expenses/:id | billing.recordPayment | E | ✅ |
| EXP-04 | PATCH /billing/expenses/:id | billing.recordPayment | E | ✅ |
| EXP-05 | POST /billing/expenses/:id/confirm | billing.recordPayment | E | ✅ |
| EXP-06 | POST /billing/expenses/:id/cancel | billing.recordPayment | E | ✅ |
| AD-01 | GET /billing/ad-spend/accounts | adSpend.read | A (owner only) | ✅ |
| AD-02 | POST /billing/ad-spend/manual | adSpend.manage | A (owner only) | ✅ |
| PAY-01 | GET /billing/payroll | payroll.read | PR | ✅ |
| PAY-02 | GET /billing/payroll/mine | payroll.read | PO (teacher own) | ✅ |
| PAY-03 | GET /billing/payroll/categories | payroll.manage | PW | ✅ |
| PAY-04 | GET /billing/payroll/:id | payroll.read | PR | ✅ |
| PAY-05 | POST /billing/payroll | payroll.manage | PW | ✅ |
| PAY-06 | PATCH /billing/payroll/:id | payroll.manage | PW | ✅ |
| PAY-07 | POST /billing/payroll/:id/confirm | payroll.manage | PW | ✅ |
| PAY-08 | POST /billing/payroll/:id/cancel | payroll.manage | PW | ✅ |

No new permission key; `permissions.ts` unchanged. `jobs.ts` untouched.

## How the rules were kept

- **AC-G01/G02:** `finance-auth.ts › financeCtx` re-checks every grant in the gate against `ROLE_GRANTS` for the real principal (user only, scope `all`, allowed role), then builds a `billing.recordPayment/all` service context and runs `ledgerAuth` (live users row, role match, fresh tx) inside every handler, GETs included. Sales (holds billing.recordPayment) → 403 `ledger administration required`. Service tokens → 403.
- **AC-G03:** static `/payroll/mine` and `/payroll/categories` registered before `/payroll/:id`; path id must be a ULID (400) and is injected; a body id that differs → 400, no write. Unknown fields/query params → 400.
- **AC-G04:** scoped missing → 404 (invoice: also when the family is not live). State conflicts stay 409. Existing `{error:{code,message}}` envelope.
- **AC-G05:** every response is an explicit allowlist projection (no history/journals/payments/notes/actor).
- **AC-G07:** expense/payroll/ad spend reuse the services' UUIDv4 hashed keys (same facts + same actor, else 409). Invoice create now has the same (D2).
- **AC-G06/G09:** money stays in the services (integer minor units, explicit currency). Closed period → 409 on every confirm and on manual ad spend.

## Decisions (fail-closed, owner unconfirmed)

- **D1 Expense gate (addendum 1):** route key `billing.recordPayment`; the in-handler gate requires billing.read + billing.recordPayment (all) + owner/admin. payroll.manage is not required for expenses.
- **D2 Invoice create idempotency (addendum 2):** migration **0063** `invoice_draft_requests(key_hash, draft_id, request_hash, created_by, created_at)`, append-only, no `family_id`, so nothing to register in privacy.ts. `idempotency_key` (UUIDv4) is **required** at the top level of the INV-02 body. The current invoice client does not send it yet, so create returns 400 until the client is updated. The fingerprint is computed without the live cap, so a replay after a cap change still returns the original id. **Revise (INV-04) has no lost-reply recovery:** a retry after a lost reply gets 409, and the client must re-read. Not done.
- **D3 INV-06 owner override:** if the draft has `owner_override` ≠ 0 (null included), a non-owner confirm → **403** `owner override confirmation required`, even after the cap is raised. Cap exceeded at confirm → 400 `invoice discount cap exceeded`. **Closed period → 409 (addendum 2 #3):** the journal insert trigger rejects posting into a locked month (`ledger_post_conflict`). The service already maps that to 409, and a test confirms no invoice/journal/history is written.
- **D4 Ad spend (AC-AD0):** owner only. Admin and marketing get a clean 403 on both routes; `ledgerAuth` is not widened. When access is denied the server returns 403, never `can_enter_manual:false` with empty rows (AC-G05: no fake empty when denied). The client treats either as unavailable. `campaign_key` must be `'account'`. The account label is `platform · currency` and never shows the external account id. No Meta write and no dual-write. Reconciling ad spend between Meta and the ledger is still open.
- **D5 Payroll period (addendum 2 #4):** the routes enforce **strict `period_end > period_start`** on create, revise and confirm. **Mismatch to flag:** the payroll client (47d242a6) and the direct service `payrollFacts` still accept `start <= end`. The service was not changed, so existing callers and tests keep their behaviour. The UI and service need to be aligned after an owner decision. Reads still show historical same-day rows.
- **D6 Payroll own (PAY-02):** dedicated query. Requirements: teacher role with payroll.read=own, an active users row, no open `teacher_suspensions`, and exactly one active linked teacher. Missing or disabled link → 404; inactive user or open suspension → 403. The scope is applied in SQL before pagination, rows are confirmed/voided only, and no caller-supplied teacher_id is accepted.
- **D7 Balances:** `paid_amount`/`outstanding` are numbers only for confirmed records, otherwise null (`payment_status: not_payable` for expenses). They are never shown as a fake zero.
- **D8 Shared SQL:** to reuse code instead of copying it, `EXPENSE_CATEGORY_LIST_SQL` is built from the same fragments as `expenseCategory`, and `PAYROLL_OVERLAP_SQL` is exported from `payroll-ledger.ts` with identical text. ConfirmBlock and confirm both use it.

## Finding (addendum 2 #5) — `enterManualAdSpend` lock check and ledger posting

From reading `ad-spend.ts` and `ad-spend-ledger.ts`:
1. **There was no closed-period check.** `enterManualAdSpend` validated account, version, cutover, level and base, then inserted into `ad_spend_entries`. It never read `ledger_effective_period_locks`.
2. **It posts no journal.** Posting is a separate step (`backfillAdSpend` / `postDeferredAdSpend` in `ad-spend-ledger.ts`). That step rejects a locked day unless an explicit `late_*` deferral reason is given. So a manual entry for a closed month was allowed and would later need an explicit deferral to post.
3. **Change made (gate only, no money logic):** `enterManualAdSpend(ctx, input, { requireOpenPeriod: true })` is an opt-in flag used only by AD-02. It checks the lock before staging (409 `ad spend period locked`) and adds a same-batch `tx.assert` against the lock view for races. Exact replays still return the original ack. Direct service callers and existing tests are unchanged. Whether manual entry for a closed month should instead be allowed and deferred at posting time needs an owner decision.

## Tests

New files only, no existing test edited: `test/finance-routes-invoice.test.ts` (20), `test/finance-routes-expense.test.ts` (23), `test/finance-routes-payroll.test.ts` (15), plus the helper `test/support/finance-routes.ts`. They cover the role matrix (owner/admin/sales/marketing/coordinator/teacher, anonymous, service token, inactive or stale users row), happy paths, error codes, idempotent replay vs changed facts/actor, concurrent duplicate requests, path/body mismatch, closed periods, owner override, inclusive overlap for payroll and teacher-own scope.
`npm run typecheck`: 0 errors. Full vitest: 134 files, 1813 passed + 1 expected-fail (pre-existing).

## Not done / out of scope

- INV-04 lost-reply recovery (D2). Updating the invoice client to send `idempotency_key`.
- Purpose-built minimal family/subscription lookups (§7) and the existing-route regressions in §8: unchanged and not re-tested here.
- Web build and browser/fake-fetch states were not run. They are the engineer's step per §10.

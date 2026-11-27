# Finance routes — integration result (pilot)

**Status:** pilot branch `pilot/claude-finance-routes-1` off `pilot/accounting-review-11` (cb78df75). Technical decision, owner unconfirmed. No merge, no deploy, no real data (tests use fictional fixtures), no paid service, no billing/credit settings touched. Spec: `docs/CLAUDE-CODE-API-REQUESTS.md` @ `pilot/docs-api-requests-1` (24e97e89) + two user addenda.

## Route table (22/22 registered; group D adds 7 more, see below)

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
- **AC-G07:** expense/payroll/ad spend reuse the services' UUIDv4 hashed keys (same facts + same actor, else 409).
  - **INV-02 draft create** requires `idempotency_key` (UUIDv4) at the top level of the body. Only the hash is stored (`invoice_draft_requests`, migration 0063, plus the no_replace guard in 0065), together with a normalized-facts hash and the actor.
  - Same key + same facts + same actor → the original `{draft_id}`, and the family is re-checked as live (404 otherwise). A changed fact (line amount, currency, dates, discount, lines) or a different actor → 409 `invoice draft replay differs`. An invalid key → 400.
  - N parallel same-key creates leave exactly one draft, one line set, one history row and one request row.
  - **CN-03 void** has the same contract (D10). **CN-04 credit note create** uses the existing durable key stored on `credit_notes.idempotency_key_hash` (same actor and facts).
- **Closed period:** an invoice confirm (INV-06) whose posting month is closed → **409**, and nothing is written. The same holds for expense/payroll confirm, manual ad spend, void (CN-03) and credit-note confirm (CN-06).
- **AC-G06/G09:** money stays in the services (integer minor units, explicit currency). Closed period → 409 on every confirm and on manual ad spend.

## Decisions (fail-closed, owner unconfirmed)

- **D1 Expense gate (addendum 1):** route key `billing.recordPayment`; the in-handler gate requires billing.read + billing.recordPayment (all) + owner/admin. payroll.manage is not required for expenses.
- **D2 Invoice create idempotency (addendum 2):** migration **0063** `invoice_draft_requests(key_hash, draft_id, request_hash, created_by, created_at)`, append-only, no `family_id`, so nothing to register in privacy.ts. `idempotency_key` (UUIDv4) is **required** at the top level of the INV-02 body. The current invoice client does not send it yet, so create returns 400 until the client is updated. The fingerprint is computed without the live cap, so a replay after a cap change still returns the original id. **Revise (INV-04) has no lost-reply recovery:** a retry after a lost reply gets 409, and the client must re-read. Not done.
- **D3a Owner override on revise/cancel (B01/I02) — technical decision, owner unconfirmed:** the stricter view was implemented in the adapter. Admin gets 403 `owner override confirmation required` on revise **and** cancel of a draft whose `owner_override` ≠ 0 (null fails closed); the owner may revise and cancel it. The money logic in `invoice-drafts.ts`/`invoice-lifecycle.ts` is unchanged. Moving the rule into the service layer is still open.
- **D3b Confirm order (I01) — technical decision, owner unconfirmed:** the confirming actor's current cap is checked first (400 `invoice discount cap exceeded`), then the owner-override rule (403). An override draft over the admin cap gets 400; within the cap (cap raised) it gets 403.
- **D3c I03/I04:** a create replay re-checks that the family is live (404). Cancel adds `tx.assert(LIVE_FAMILY_SQL)` to its own batch, so a family merged or deleted between the read and the commit → 409 with nothing written (race test).
- **D3d I06:** `invoice_draft_requests` (and `invoice_draft_void_requests`) have no `family_id`, so they are listed in `ModuleDef.tables` only and are not registered in privacy.ts. I found no test or rule that requires registering tables without `family_id`: `test/privacy-registry.test.ts` checks only family_id tables, and it passes.
- **D3 INV-06 owner override:** if the draft has `owner_override` ≠ 0 (null included), a non-owner confirm that is within that actor's cap → **403** (see D3b for the order) `owner override confirmation required`, even after the cap is raised. Cap exceeded at confirm → 400 `invoice discount cap exceeded`. **Closed period → 409 (addendum 2 #3):** the journal insert trigger rejects posting into a locked month (`ledger_post_conflict`). The service already maps that to 409, and a test confirms no invoice/journal/history is written.
- **D4 Ad spend (AC-AD0):** owner only. Admin and marketing get a clean 403 on both routes; `ledgerAuth` is not widened. When access is denied the server returns 403, never `can_enter_manual:false` with empty rows (AC-G05: no fake empty when denied). The client treats either as unavailable. `campaign_key` must be `'account'`. The account label is `platform · currency` and never shows the external account id. No Meta write and no dual-write. Reconciling ad spend between Meta and the ledger is still open.
- **D5 Payroll period (addendum 2 #4):** the routes enforce **strict `period_end > period_start`** on create, revise and confirm. **Mismatch to flag:** the payroll client (47d242a6) and the direct service `payrollFacts` still accept `start <= end`. The service was not changed, so existing callers and tests keep their behaviour. The UI and service need to be aligned after an owner decision. Reads still show historical same-day rows.
- **D5a Strict period kept (message 2) — technical decision, owner unconfirmed:** the routes stay strict `end > start`, and the payroll screen will be aligned by the screen lane. **An equal-date draft created by an older client (or by the direct service) cannot be confirmed through PAY-07: it gets 400 `payroll period must end after it starts`.** An already-confirmed historical equal-date document still replays its original confirmation, because the strict rule applies only to drafts.
- **D6 Payroll own (PAY-02):** dedicated query. Requirements: teacher role with payroll.read=own, an active users row, no open `teacher_suspensions`, and exactly one active linked teacher. Missing or disabled link → 404; inactive user or open suspension → 403. The scope is applied in SQL before pagination, rows are confirmed/voided only, and no caller-supplied teacher_id is accepted.
- **D7 Balances:** `paid_amount`/`outstanding` are numbers only for confirmed records, otherwise null (`payment_status: not_payable` for expenses). They are never shown as a fake zero.
- **D8 Shared SQL:** to reuse code instead of copying it, `EXPENSE_CATEGORY_LIST_SQL` is built from the same fragments as `expenseCategory`, and `PAYROLL_OVERLAP_SQL` is exported from `payroll-ledger.ts` with identical text. ConfirmBlock and confirm both use it.

## Group D — invoice void / credit notes CN-01..07 (spec §11 @ pilot/docs-api-requests-2, 48719200)

| ID | Route | Done |
|---|---|---|
| CN-01 | GET /billing/correction-invoices (limit≤100, cursor) | ✅ |
| CN-02 | GET /billing/correction-invoices/:id/preview (operation, amount, currency, reason_code, draft_id, credit_note_id?) | ✅ |
| CN-03 | POST /billing/invoice-drafts/:id/void `{reason_code, preview_token, idempotency_key}` → `{invoice_id, draft_id:null}` | ✅ |
| CN-04 | POST /billing/credit-notes | ✅ |
| CN-05 | GET /billing/credit-notes/:id | ✅ |
| CN-06 | POST /billing/credit-notes/:id/confirm `{preview_token}` | ✅ |
| CN-07 | POST /billing/credit-notes/:id/cancel `{}` | ✅ |

All seven routes use route key `billing.recordPayment` and gate **C**, which is the same as I: billing.read + billing.recordPayment (all), owner/admin, live ledgerAuth. They are thin adapters over `voidConfirmedInvoice` and `createCreditNote`/`readCreditNote`/`confirmCreditNote`/`cancelCreditNote`. There is no new money logic and no generic journal posting. A missing record or a non-live family → 404.

- **D9 preview_token (AC-CN-PREVIEW) — technical decision, owner unconfirmed:**
  - **Token format:** `base64url(payload).base64url(HMAC-SHA256)`. The payload carries version, operation, actor, invoice/draft/note ids, issued-at, the snapshot digest and the reviewed debt/credit split.
  - **Signing key:** derived with HKDF (info `wahy:finance-preview-token:v1`) from the existing `TOTP_ENC_KEY` secret. It fails closed (500) if the secret is missing. **A dedicated secret is recommended before production.**
  - **TTL:** 10 minutes (pilot constant).
  - **Snapshot:** the same predicates as the owning service. For void: confirmed managed draft, unpaid open invoice, reconciled single posting, original and current periods open, mirrored reversal lines. For credit: managed live invoice, configured reason, cap against prior confirmed notes, refund exclusion, debt/surplus split, payment reconciliation for surplus, role→account mapping.
  - **Write check:** at void/confirm the snapshot is recomputed and must equal the token's digest. Otherwise → 409 `preview changed; preview again`, and nothing is written.
  - **Atomic pins:** its DB facts are then pinned with `tx.assert` inside the service's own commit batch: invoice row and balance, prior credits, credit dependency, mapping, open periods.
  - **Race test:** a credit dependency created after the read is caught in the batch (409, nothing written).
  - **Token rejection tests:** a token bound to another actor, operation, draft or note, a tampered token, an expired token, or stale facts → 409. A missing or malformed token → 400.
- **D10 CN-03 void idempotency:**
  - **Finding:** the existing `voidConfirmedInvoice` is **not** naturally idempotent by state. A second call on a voided draft returns 409.
  - **What I added:** a required UUIDv4 `idempotency_key`, backed by `invoice_draft_void_requests` (**migration 0064**): key hash, draft_id UNIQUE, invoice_id, request hash (draft + reason), actor. It has no_update, no_delete and no_replace guards, and a trigger requiring a voided version-3 history row by the same actor.
  - **Same batch:** the row is appended to the void's own batch through a commit hook on the Tx view. The service's fresh-Tx (`pending === 0`) check is not bypassed: the write is added only when the service itself commits. The row therefore exists if and only if the void committed.
  - **Replay:** same key + same facts + same actor → the original `{invoice_id, draft_id:null}` (no token needed on replay; the family is re-checked as live). Changed reason or a different actor → 409. Concurrent same-key voids → one reversal journal and one request row.
- **D11 Void is stricter than the service:** CN-03 also requires no live credit note and no credit application on the invoice, pinned in the batch. The void service itself does not check this.
- **D12 CN-06 replay:** if the note is already confirmed, a token for that note and actor returns the stored result, but only if its reviewed split matches the stored debt/credit. Otherwise → 409.
- **D13 CN-01 flags are hints:** `void_allowed`/`credit_allowed`/`creditable_amount` use the same predicates, but the preview is authoritative. `credit_reasons` comes from `finance.credit_note_reason_codes`, with fixed Arabic labels for the default codes (otherwise label = code), and is `null` if the setting is invalid. `family_name` is the card's parent name; no phone or email is returned.
- **D14 Service exports (no logic change):** `UNPAID` (invoice-lifecycle.ts), `MANAGED`/`REFUNDED`/`CREDITED`/`reason` (credit-notes.ts), and `readCreditReasons` (extracted from `reason()`) are now exported. In correction-common.ts the mapping SQL was extracted, with identical text, into `correctionMapping`/`correctionAccount`; `stageCorrection` still uses it. Two read-only SQL strings in the adapter mirror service text: the original journal lookup and the payment-reconciled predicate.

## Group C review tests (message 2)

`test/finance-routes-payroll-review.test.ts` has one single-layer test per guard:
1. own-scope check (`auth.scope` and the SQL `teacher_id` filter)
2. teacher-role check
3. link guard (0 links and 2 links → 404)
4. cursor validation
5. strict period on confirm
6. the non-draft confirm guard
7. bindId required on confirm
8. no `posting_date` leak for drafts
9. the paid-balance check

It also pins that /mine is scoped in SQL before pagination: newer rows from another teacher never shorten the teacher's own page.

Each guard was removed one at a time and the suite was re-run; all 10 removals (1 has two) failed a test.

- **One non-test change:** `ownTeacher(c, lookup = scopeFor)` now takes an optional grant lookup, with the default unchanged. Without it the role check (2) cannot be isolated: with the real grants it is masked by `scopeFor` and by the users-row role.
- **Read stubs:** the DB already enforces no `posting_date` on drafts (CHECK) and a single teacher per user (`teachers.user_id` UNIQUE). Tests (3, two links), (8) and (9) use a read stub to isolate the adapter's own defense-in-depth layer.

Message 4 follow-up (`test/finance-routes-payroll-review-2.test.ts`) closes the two remaining group C survivors:
- **ConfirmBlock non-draft guard:** confirmed and cancelled documents in a closed period report `confirmation_block: null`, and confirming them again → 409. Without the guard the lock (and the overlap) would produce a block.
- **Own-scope layer alone:** a valid teacher principal is denied when the `ownTeacher` lookup seam reports a non-own scope.

Both mutants are now caught.

## Group D review tests (message 3)

`test/finance-routes-credit-review.test.ts`:
- **(1) In-batch live-family races** for CN-06 confirm, CN-07 cancel and CN-03 void: the family stops being live between the read check and the batch → 409 with nothing written. Without the race, the routes answer 404.
  - **Survivor (equivalent mutant):** removing *only* the adapter's `tx.assert(LIVE_FAMILY_SQL)` in confirm or cancel still survives. The credit-note service's own `guardInvoice` asserts the same predicate in the same batch.
  - Removing the adapter assert **and** the service assert is caught. The adapter asserts stay as defense in depth.
- **(2) REFUNDED check in the credit preview:** an invoice with a prior cash refund → 409 `invoice already refunded` at the preview adapter. This kills the mutant.
  - A real legacy cash refund needs the full approval/payment/ledger chain behind about 15 refund triggers. The test therefore uses a read stub for the REFUNDED predicate, and calls the preview adapter function directly rather than over HTTP.
- **(4) preview_token pins:**
  - Expired token (TTL 10 min) is rejected for void and credit confirm; a token just inside the TTL is accepted.
  - A token for another draft, another note or amount, or another actor is rejected.
  - A tampered signature, a tampered payload (forged split) or a token signed with another key is rejected.
  - A missing signing key fails closed with 500 `preview signing unavailable`, both on the adapter and over HTTP, with nothing written.
  - **Binding checks alone:** the actor and note bindings are now each killed alone, through the confirmed-note replay path where the digest is not consulted. The draft binding is an equivalent mutant: a confirmed invoice has exactly one draft (`invoice_draft_history.invoice_id` UNIQUE), and the invoice binding still rejects.
- **Message 5, checks masked by other layers, each pinned alone** (`test/finance-routes-credit-review-2.test.ts`). The tests use a test-side re-signer with the same HKDF derivation, so exactly one field changes while the signature stays valid.
  - **Operation binding:** a void token re-labelled as credit is refused by the void route, and a credit token re-labelled as void is refused by the credit-note route (confirmed replay path).
  - **Invoice binding:** a token carrying another invoice id is refused, on void and on the credit replay path.
  - **Future issued-at:** an `iat` more than 60 s ahead is refused; 30 s ahead (clock skew) is accepted.
  - **Length cap:** a well-formed 1025-character token → 400 `invalid preview token` before any signature verification. A 1024-character token reaches verification (409), and below 16 characters → 400.
  - Each of these checks was removed on its own and the test failed. A re-signed but unchanged token is accepted, as a control.
- **(3) Limit of the race tests:** the race tests (I04, AD-02 lock, payroll concurrent confirm, CN void/confirm/cancel, same-key creates) prove the outcome on the D1/Miniflare test harness, which runs a batch atomically and serially. Most of them simulate the interleaving with a read stub, so they show that the in-batch guard decides the result; they do not show true concurrent interleaving on production D1.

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

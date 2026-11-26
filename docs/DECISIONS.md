# Decision and policy register (Wahy Academy)

Status: UNAPPROVED DRAFT on pilot branches. Fake data only. Defaults below are TEMPORARY test-environment defaults, not owner decisions. Money logic is reviewed by ChatGPT only, not an independent human/Opus review.
Source of numbering: owner decisions PDF v4 (31 questions). Ahmed's 26 Nov 2026 14:40 mandate: technical decisions are taken by the engineer; operating policies get editable defaults; binding commercial/financial decisions are prepared and recorded as needing owner approval before production; security and irreversible changes are documented and need approval outside the test environment.

Classes: 1 = technical (decided and built by the engineer). 2 = operating policy (editable default, runs in the test environment). 3 = binding commercial or financial decision (prepared; owner approval needed before production). 4 = security or irreversible change (documented; approval needed outside the test environment).
Editable: setting = changeable through the central Settings layer once it exists; fixed = security invariant, never a setting.
Status: implemented | designed | planned | blocked-claude-code | needs-owner.

## Format
Each entry: `Q<n>` | title | class | default | editable | owner approval before production | status | tests.

## A. Money and billing
Q1 | Who confirms a price | 3 | A test price cannot be used on production until owner/admin confirms; mark "confirmed by/date" | setting (flag) | yes | planned | none yet
Q2 | Who issues invoices | 3 | Owner/admin only, monthly screen; sales never | fixed (permission) | yes | blocked-claude-code (new permission) | none yet
Q3 | Days until an invoice is late | 2 | 7 days after due date | setting finance.overdue_grace_days (sensitive: audited reason required) | yes (value) | planned | none yet
Q4 | Payment larger than invoice | 3 | Refuse; credit balance later | fixed for now | yes | implemented | test/billing-slice1.test.ts
Q5 | Refunds | 3 | Owner/admin only, with a reason, as a separate step; never undoes "paid" | fixed rule | yes | planned (waits on refund policy) | none yet
Q6 | Sibling and other discounts | 3 | Written on the invoice line; extra discounts need owner approval | setting | yes | planned | none yet
Q7 | Fifth week | 3 | Charge a fifth lesson only if set for that month | setting (per month) | yes | planned | none yet
Q8 | Payment methods and reference | 2 | Reference stays UUID and card data is never stored (security invariants); only method names are editable | setting payment.methods (method names only); UUID and no card data fixed | yes (list) | planned | test/billing-slice1.test.ts
Q9 | Zero amount in import | 2 | Accept, list under "review this"; currently accepted and flagged no_list_price when no applicable matching list price exists | setting | no | implemented (zero acceptance), planned (dedicated review flag) | import tests
Q10 | Payment date limit | 2 | Future skew default 5 minutes (editable, unconfirmed; hard ceiling 5); Backdating default 7 days (editable, unconfirmed; range 0–30), all creators except human owner/admin | setting finance.backdate_days_sales, finance.future_skew_minutes (sensitive: audited reason required) | yes (number) | implemented (registry-backed future skew and backdating) | test/billing-hardening.test.ts, test/billing-finance-config.test.ts, test/billing-backdate-config.test.ts
Q11 | Protect recorded money from edit/delete | 4 | Corrections are new rows; DB triggers on financial rows | fixed | yes | designed (waits on correction policy) | none yet
Q12 | Exchange rate | 3 | EGP per 1 USD, daily, entered by hand; stored, never converted or rounded | setting | yes | planned | none yet
Q13 | Payment request then confirmation | 3 | Sales create a request; owner/admin confirm or reject; direct recording closed; admin acts as finance | fixed workflow | yes | implemented (draft, pilot/backend-requests-1) | test/billing-requests-*.test.ts, test/billing-direct-path-closed.test.ts
Q14 | Rejection reasons | 2 | Eight reasons: amount mismatch, no proof, wrong receiving account, duplicate, transaction not found or not received, wrong currency, incomplete payment data, other (note required). Add, rename, disable, reorder; history kept. Production confirmation: the PDF listed five reasons and Ahmed specified eight; seed the eight for testing only when the managed list is built | setting (managed list) | yes (list) | implemented (catalog schema, seed, DB guards and reject service), planned (catalog management and note display) | test/billing-reasons-migration.test.ts, test/billing-reasons-service.test.ts
Q15 | Pending request lifetime | 2 | 24h reminder, 3 days escalation to management, 7 days marked "late in review"; timers are review markers only, never auto-reject, auto-expire or delete; re-validate invoices and balances on confirm | setting payment.request_reminder_hours, payment.request_escalation_days, payment.request_late_review_days (sensitive: audited reason required) | yes (values) | planned | none yet
Q16 | Service tokens recording payments | 4 | Blocked: only a user with role owner or admin records or confirms. Future gateway integrations need own scoped permission, signature verification, dedupe, reconciliation, full audit and an approval policy. No automated money path is enabled; the token block is a security invariant, never a setting | fixed | yes | implemented (block); designed (gateway extension point) | test/billing-slice1.test.ts, test/billing-direct-path-closed.test.ts

## B. Permissions (Claude Code)
Q17 | tasks.* permission | 1 | Add tasks.read and tasks.write | fixed | no | blocked-claude-code | none
Q18 | Money permissions and finance role | 3 | Owner/admin only; sales create requests | fixed | yes | blocked-claude-code | none
Q19 | Stale family stage can overwrite newer | 1 | Compare-and-set on the displayed stage | fixed | no | blocked-claude-code (M-02) | none
Q20 | Structured import conflict list | 1 | Add to error shape | fixed | no | planned | none

## C. Reports and notes
Q21 | Funnel "converted" | 2 | First payment only; renewals are a separate report. Current report counts distinct families entering paid or active within each period, so a family may count again in a later period | setting | no | planned (first-payment-only reporting) | pipeline tests
Q22 | Sales team view | 2 | No team view now; owner/admin/marketing see all | setting | no | implemented | reports tests
Q23 | Who reads lesson and conflict notes | 4 | Owner, admin, coordinator; teachers their own lessons only | fixed (privacy) | yes | planned | none yet

## D. Ad spend (Meta)
Q24 | Monthly manual entry | 2 | Daily rows only | fixed | no | implemented | meta tests
Q25 | Both ad accounts by hand | 2 | Both; EGP rows carry the charged amount | fixed | no | implemented | meta tests
Q26 | Campaign total plus details | 1 | Refuse, to avoid double count | fixed | no | implemented | meta tests
Q27 | Automatic Meta sync | 4 | Design only; read-only token through a secure link, never in chat | n/a | yes | designed | none

## E. Smaller product questions
Q28 | Teacher at 100% capacity | 2 | Block at 100%; current guard blocks increases beyond the maximum unless owner/admin records an override reason, with a warning at the threshold configured for warnings | setting academic.capacity_block_percent (sensitive: audited reason required) | no | implemented (existing capacity guard), planned (configurable block threshold and block at exactly 100%) | none yet
Q29 | Hide currency from roles without money access | 1 | Yes | fixed | no | planned | none yet
Q30 | Retry key retention (subscriptions) | 2 | 24 hours | setting subscription.retry_key_retention_hours (not sensitive) | no | planned | none yet
Q31 | Payment key format and max invoices per payment | 2 | UUID keys, 10 invoices (editable, unconfirmed default; hard ceiling 50); payment idempotency stays permanent | setting finance.max_allocations (bounded 1-50; sensitive: audited reason required); key format fixed | no | implemented (registry-backed allocation limit and request DB guard) | test/billing-slice1.test.ts, test/billing-finance-config.test.ts

## F. Gateway and notification foundation
Q32 | Verified gateway payment review | 4 | Ahmed's temporary test-environment default: option A, human owner/admin confirmation of a verified gateway payment request. Option B disabled. Not an owner decision or production approval. Source message: wamid.HBgMMjAxMDYyMDQwMTgxFQIAEhgWM0VCMEREMkQ5OTcwNkMyMzcwNjYxRgA= | fixed review workflow; no live gateway | yes | designed (temporary test default), needs-owner | docs/PAYMENT-GATEWAY-EXTENSION.md
Q33 | Family local quiet hours | 2 | 21 to 08 local hours, provisional test defaults only; TODO(owner): quiet-hours policy, including equal endpoints and midnight crossings | setting notifications.quiet_hours_start, notifications.quiet_hours_end (sensitive: audited reason required) | yes (number) | implemented (registry only), planned (policy), needs-owner | test/notification-foundation.test.ts
Q34 | Maximum notification attempts | 2 | 5 attempts, provisional test default, hard technical range 1-5 | setting notifications.max_send_attempts (sensitive: audited reason required) | yes (number) | implemented (registry only), planned (retry), needs-owner | test/notification-foundation.test.ts
Q35 | Retry backoff base | 2 | 5 minutes, provisional test default, range 1-60 | setting notifications.retry_backoff_base_minutes (sensitive: audited reason required) | yes (number) | implemented (registry only), planned (retry), needs-owner | test/notification-foundation.test.ts
Q36 | Client trial reminder lead times | 2 | 24h and 1h, provisional test defaults, each 1-168 hours; ordering validation deferred to future setter | setting notifications.trial_reminder_24h_lead_hours, notifications.trial_reminder_1h_lead_hours (sensitive: audited reason required) | yes (number) | implemented (registry only), planned (planner), needs-owner | test/notification-foundation.test.ts
Q37 | Late reminder and fallback language | 2 | TODO(owner): decide late-reminder policy and fallback language; no fallback selected, no template text or sending yet | planned policy; template catalog deferred to N4 | yes | needs-owner | none yet

## Config registry (read-only groundwork)
All fifteen registered keys are temporary test-environment values only; 3D1 connects max allocations and future skew to billing; 3D2 connects backdating for payment requests. The other consumers remain pending. Bounds are provisional technical validation limits, not production policy: overdue grace 0-30 days, future skew 0-5 minutes, sales backdating 0-30 days, allocations 1-50, reminder 1-168 hours, escalation 1-30 days, late review 1-90 days, capacity 1-100 percent, subscription retry retention 1-168 hours. Sensitive keys require an audited reason when a core-owned setter is implemented. Cross-key timer ordering and owner approval enforcement belong to that future write path. Registry metadata does not itself authorize writes or change historical facts.

## Security invariants (never settings)
Implemented on the current pilot: integer minor units, no floats; currency never defaulted; idempotency uniqueness on payments; backend permission checks; DB triggers (live family, allocation guard, confirm guard); audit_log append-only; every table with family_id registered in privacy.ts; service tokens cannot record money.

Required before Production, not yet fully implemented: no deletion or edit of confirmed financial rows (corrections must be new rows; Q11). Changes to settings must never rewrite past financial or subscription records without an explicit authorised correction; this remains a mandatory invariant for the planned central Settings layer.

### 3D1 finance consumers (class 2, editable, unconfirmed defaults)
- `finance.max_allocations`: default 10; integer 1–50; immutable security ceiling 50. Applies to new direct payments, new requests, and confirmation; a pending request exceeding a subsequently lowered limit stays pending until policy permits confirmation or it is rejected. Existing exact replays and historical rows remain valid. The request allocation DB trigger independently resolves the setting at insert time.
- `finance.future_skew_minutes`: default 5; integer 0–5; immutable security ceiling 5 minutes. Applies at request creation, direct recording and confirmation; exact replays do not reapply the time gate. Both settings fall back to registry defaults for missing, deleted, malformed or out-of-range values. Billing only reads settings; owner approval of production defaults remains outstanding.

### 3D2 request backdating (class 2, editable, unconfirmed default)
- `finance.backdate_days_sales`: default 7; integer 0–30; missing, deleted or invalid values fall back to 7. New requests by every principal except a human owner/admin must have `paid_at` no earlier than the request clock minus the configured number of 24-hour days; equality is allowed. Service tokens are included in this stricter pilot default. Zero prohibits any backdating; the separate future skew still applies. Existing exact replays bypass this policy, and admin confirmation does not reapply the creator's backdating window. Billing only reads settings; audited admin configuration writes and approval remain the responsibility of the future core-owned Config Management API.

### Step 4 — Settings change history (core-owned, fixed append-only invariant)
- `settings_change_history` records effective old/new values for registered keys only, with a human actor, required reason (1–200 Unicode characters), UTC change time and immediate `effective_from = changed_at`. No-op changes are rejected. The original nine registry integer bounds are also enforced by the history schema (0026); 0027 widens it to fifteen keys. Further registry expansion requires a reviewed migration. No family or teacher references, prices, secrets or security-invariant keys. Free-text reasons must never contain personal data or secrets; they are not duplicated into general audit rows.
- The pure builder validates both values, and the core staging helper guards the observed settings row and stages settings + history + both audit entries in one fresh transaction (one change per transaction). It does not expose a route or commit by itself. Admin authorization, approval enforcement and future scheduling are deferred to the core Config Management API. Existing payments, invoices, requests and subscriptions are not rewritten by configuration changes; current policy still applies to new operations and pending confirmations as specified in 3D1/3D2. Tests: `test/settings-history.test.ts`.

### N1 notification foundation (unconfirmed — owner to confirm)
- Tasks owns `notification_queue`; intent only, no destination, child name, message body or raw provider payload. Template keys are stable identifiers, not approved text. Language is a nullable `ar`/`en` intent selector; unsupported or missing language remains a TODO(owner), never silently defaulted. No planner, sender, adapter, route, cron hook or template catalog is enabled. Existing staff reminders are unchanged.
- Statuses: pending -> leased/cancelled; leased -> pending/sent/cancelled/dead_letter. Terminal delivery facts cannot change. The sole terminal-row metadata exception is verified canonical family reassignment on merge (family_id and updated_at only). No deletion/replacement; dedupe is unique across all states. Pending/leased rows are cancelled on opt-out or erasure; merge moves references and cancels active intents if the destination is ineligible. Provider acceptance is not delivery/read. The external_id is an opaque ULID correlation reference; a real adapter must map its provider identifier safely to this reference in N4, without storing raw personal identifiers in the queue. Retry, leases and system_alert generation are deferred to N3; production adapter and templates/languages to N4. The enqueue path must use a guarded insert or preflight/replay because the replacement guard rejects duplicate inserts even with OR IGNORE.
- Migration 0027 widens the history schema from nine to fifteen integer keys, preserving all old rows, constraints, indexes and append-only protections. New keys have bounds from Q33-Q36. All defaults and policy choices remain unconfirmed. Reviewed by ChatGPT only.

# Payment gateway extension — future option

**Delegation attribution — unverified:** the retained wording `delegated by Ahmed, the user` is an unverified attribution, not evidence of a historical delegation, legal ownership, authorization or owner approval. Review evidence is separate and scoped to the actual run/review and SHA, or explicitly unknown SHA.

Proposal-label delta from `pilot/docs-label-unify-2` (`b2bc4725f652ba3cda7a92e5e0c746298fa1e431`), reconciled on the current documentation line: the label does not imply a review; record review evidence only where it exists, with the reviewed part/scope and exact SHA (or explicitly unknown SHA). Historical verdicts, pending/unverified attribution, owner decisions and newer evidence are preserved; no Git merge or runtime change.

**proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner.** Reviewed by ChatGPT only, not an independent human review; no recorded 011 review of this proposal.

Design note only, based on the finance pilot at `2f5216c`. No provider is selected, no integration is authorized, and no money path is enabled. See [DECISIONS.md](DECISIONS.md), especially Q8, Q10, Q11, Q13, Q16 and Q31, and CLAUDE.md sections 4, 8 and 10.

## 1. Keep the current workflow

- Billing owns payment requests, payments and allocations. Sales and currently scoped service tokens can submit requests, not directly record or confirm payments. Human owner/admin can confirm or reject another actor's pending request; the existing self-decision guard remains.
- A pending request is not revenue and does not reserve invoice balances. Confirmation rechecks the live family, invoice balances, currency, allocation count, time limits and duplicate-payment guards, and atomically records the payment, allocations, invoice status, decision, audit and outbox event.
- Direct recording remains human owner/admin only. Never impersonate a human or grant ordinary service tokens a bypass.
- Preserve append-only request facts, request allocations, rejection-reason identities, settings history and audit. Preserve the allowed request decision and privacy transitions. Full immutability of confirmed financial rows and explicit correction policy remain required before production (Q11), not claimed complete.

## 2. Future integration point

Proposed flow: verified webhook/callback -> dedicated gateway principal -> validated pending payment request -> authorized decision -> existing billing confirmation path -> `payment.recorded` outbox.

The adapter must authenticate the callback before processing, resolve the internal family/invoice references, verify the external transaction against trusted provider evidence, and reconcile amount, explicit currency and allocations. Unknown, conflicting or unreconciled facts must not create a payment. A browser redirect alone is not proof of payment.

Deduplicate the provider's stable event and transaction identities before creating a request. Preserve a stable mapping to the current opaque UUID v4 idempotency key and transaction reference; never generate a new payment key per retry or put raw provider identifiers or card data into billing. The mapping, storage and reconciliation details are for Claude Code to design. Duplicate deliveries return the existing result or conflict on changed facts; concurrent deliveries must not create duplicate money. Distinct pending requests may currently share a transaction reference, but the same non-null reference cannot be recorded twice as a payment.

**Pending owner question — Q16 extension / Q32 (class 4):** How should a verified gateway request be decided for production? Option A remains a temporary test-environment default only. Attribution of its selection to أحمد (المستخدم، ليس مالكا قانونيا) is unverified / غير موثق/غير متحقق منه; this is not an owner decision or production approval.

- **Option A — human review:** a human owner/admin confirms or rejects using the current review workflow. This preserves the current confirmation authorization and is the only behavior permitted by today's code.
- **Option B — automated confirmation:** a separately authorized gateway-specific decision path, only after explicit owner approval and Claude Code's contract/security review. It must still create a request first and use the same atomic confirmation checks, with attributable audit, reconciliation and duplicate protection. It must not weaken human self-decision rules or open the direct path.

Option A remains the temporary test-environment default (Q32 in DECISIONS.md); its attribution to أحمد (المستخدم، ليس مالكا قانونيا) is unverified / غير موثق/غير متحقق منه; proposal by engineer and ChatGPT (delegated by Ahmed, the user; attribution unverified), unconfirmed by owner. Option B remains disabled. Until owner approval and Claude Code's review, no automated confirmation or live integration is authorized; changing a setting must not enable it.

## 3. Claude Code ownership / prerequisites

Claude Code owns the contract and live-integration changes, not this pilot's implementation scope:

- Design the dedicated gateway principal kind and/or dedicated scoped permission in contracts, actor representation and RBAC; keep request creation separate from payment decision authority.
- Design the webhook route/guard, raw-body signature verification, timestamp/replay protection, provider event deduplication and reconciliation. Fail closed before business writes; callbacks with invalid signatures must not reach billing.
- Keep signing secrets and API credentials in environment-specific `wrangler secret` only, never in source, Git, D1, settings history, logs or event payloads. Staging and production must be isolated.
- Implement provider adapter under `src/integrations/`, any required contract/dispatcher changes and live integration. Billing remains the only writer of its tables; use the existing atomic transaction/outbox pattern, not raw cross-module writes. Do not emit `payment.recorded` for a pending request.

## 4. Explicitly undecided

TODO(owner): provider, fees, supported gateway currencies, refunds/chargebacks, settlement and actual money movement, and any associated policy or cost approval. No fee calculation, FX conversion, refund workflow, live credential, paid service or deployment is authorized by this document.

## 5. Non-negotiable acceptance checks

- Explicit supported currency; no default or silent conversion. Positive safe integers in minor units, never floating-point monetary amounts. Preserve allocation equality, invoice/family/currency checks, configured limits and hard bounds; do not change historical facts or bypass backdating/future-skew rules for gateways.
- Permanent payment idempotency and uniqueness of non-null recorded `txn_ref` hashes. Exact replay stays idempotent; changed inputs conflict. Reject over-allocation, duplicates and invalid or closed/anonymized family targets, including under concurrency.
- Preserve atomic audit and decision attribution; no card data, personal details or secrets in callback logs, references, audit payloads or events. Any new table containing `family_id` or `*_family_id` must be classified in `src/worker/privacy.ts` and follow merge/anonymization ownership rules. Use fictional test data only.
- Required new tests before integration approval: invalid/missing signature and replay window; dedicated permission and ordinary-token denial; duplicate/concurrent callbacks and conflicting payloads; invalid currency/amount/allocation and reconciliation failure; pending vs confirmed revenue and `payment.recorded` emitted once; atomic rollback, immutable history and privacy checks. Test the approved review option explicitly, and keep existing finance tests passing. Typecheck, full suite and staging security review are required before any live use.

This is a future extension note only. Current finance rules and production approval requirements are unchanged.

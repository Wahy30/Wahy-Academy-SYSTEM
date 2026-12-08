# Chatter coverage audit — what the system records vs. what the chatter shows

Pinned to `6f1c05a9` (branch `instinct/odoo-header-order-2026-12-07`), 7 December 2026.
Request: Ahmed, WhatsApp 9:43 PM 7 Dec, on the chatter of INV/2026/00192 — name the creator as its own event, record every action, keep the old and the new value, cover the whole system, and do it in the shared chatter component rather than one screen.

Everything below is read from the code at that commit, not from the screen.

## Method (so the counts can be checked)

- Every audit write in `src/` was extracted statically: object literals carrying `action: '…'` plus the `entity: '…'` in the same literal. Result: **411 audit write sites**, **339 distinct (entity, action) pairs**, **122 entities**.
- Two writers build the action from a variable (`invoice-lifecycle.ts:66` `copy?'return_to_draft':'void'`, `expenses.ts:42` `action: status`), so they are missing from the literal count and were added by reading the file. Same for the direct `INSERT INTO audit_log` in `ledger-reconciliation.ts:73` and `alerts.ts:54`.
- Write routes: `POST` 197 + `PATCH` 22 + `DELETE` 11 = **230** (`src/modules/*/module.ts`).
- Tables created across `migrations/`: **160** (includes 3 test scratch tables and 3 `*_copy` tables and the duplicated `settings_change_history_00xx` series).
- Arabic action labels: the `LABELS` map in `src/shared/audit-labels.ts` holds **42** entries; the code writes **155 distinct action names**, so **125 action names** have no label.
- Chatter coverage is read from `src/contracts/chatter-access.ts` (9 entity types), `src/modules/chatter/service.ts` (`auditScope`), `src/shared/audit-labels.ts` (`CHATTER_AUDIT_FILTER`), and the migration CHECK in `migrations/0160_entity_chatter.sql:5`.

## What the audit layer already does well

The `Tx` contract makes the audit row a required third argument of every `tx.run` (`src/contracts/module.ts:84`), so a module write cannot exist without an audit row, and `audit_log` is append-only by trigger (`migrations/0002_core_foundation.sql:48`). The actor is taken from the transaction (`user:…` / `service:…` / `handler:…` / `job:…` / `cron:…`), so the "who" is structurally present on 411 sites. Families and children already write full field-level before/after (`families/service.ts:297,601`), users too (`core/users.ts:156`).

The problem is not that the data is absent. It is that most of it never reaches a screen, and the one screen that shows anything does it with its own private code.

## Findings

**F1 — The chatter component never renders a value diff.** `Chatter.tsx` receives `meta` on every row (`Chatter.tsx:15`) and renders only `item.text` (`:139`). Even the `invoice.created` row's own meta (reference, state, total, written at `invoice-issuance.ts:175`) is never displayed. Zero of the 339 pairs can show "من X إلى Y".

**F2 — The shared service throws the diff away before the component sees it.** The audit branch of `list()` selects `a.action` and `a.entity` only (`chatter/service.ts:192`) and returns `meta: null` for every audit row (`:213`). `before_json`/`after_json`/`reason` are never read, although the same query in `ledger-audit.ts:43` already reads them.

**F3 — The invoice screen is a parallel, per-screen timeline.** `InvoicePageScreen.tsx:109` builds `chatterExtra` from `data.chatter`, `Chatter.tsx:110` then hides every system row (`hasExtra && r.kind === 'system'`), and the text comes from `LedgerAudit.tsx:61` (`describeEvent`) — a second description layer next to `audit-labels.ts`. That is the exact thing Ahmed asked to remove, and it is where the current behaviour comes from.

**F4 — Creation is labelled as issuance, and the creator is not named.** `describeEvent` renders `action === 'create'` on an invoice as `اتصدرت` (`LedgerAudit.tsx:70`). The invoice row is only ever created at issuance (`invoice-issuance.ts:172`), so the invoice's first event says "issued" and never "أنشأها فلان". The dedicated `invoice.created` system row (`:175`) is written with `created_by = 'module:billing'` (`chatter/service.ts:166`), so it carries no person either. Of the 86 `create` pairs in the code, exactly one has a dedicated event row, and it has no actor.

**F5 — 293 of 339 pairs cannot appear in any chatter.** The DB CHECK (`0160_entity_chatter.sql:5`), `ENTITY_TYPES` and `CHATTER_DOMAIN` are the same nine types: invoice, invoice_draft, family, child, subscription, trial, teacher, payment, credit_note. Expenses, payroll, staff, users/roles, settings, period close, reconciliation, refunds, journal entries, lessons (except as children of a subscription) and everything else are invisible in every chatter. Widening this needs a migration: SQLite cannot alter a CHECK, so the table is rebuilt.

**F6 — Even inside the nine types, 18 of 46 pairs render as "تحديث على السجل".** `auditActionText` falls back to a generic sentence (`audit-labels.ts:16`). Missing on chatter entities: `credit_application`, `payment_reversal`, `reissue`, `change_close`, `generate_lessons`, `default_join_url`, `emergency_suspend`, `attendance`, `group`, `offer`, `report`, `reschedule`, `opt_out`, `ads_opt_out`, `merged_into`, `priority_suggested`, `redact_related`, `stage_cache`.

**F7 — Where before/after exists, it is often partial or wrong.** `invoices` `update` records `{status}` only (`billing/service.ts:128`); the void path hardcodes `before:{status:'open'}` regardless of the real prior state (`invoice-lifecycle.ts:66`); `expense_history` writes `after` only (`expenses.ts:42`); `payments` and `payment_allocations` write `after` only; `invoice_drafts` has no `update` action at all — an edit is a new draft row (`invoice-drafts.ts:129`), so the previous values live in a different record id that no chatter reads.

**F8 — Document-level children are only partly in scope.** The invoice chatter's scope is invoices + allocated payments + credit notes (`chatter/service.ts:73-77`); `invoice_lines`, `invoice_draft_history`, `payment_reversals`, `credit_applications`, `credit_note_history` are outside it. The family chatter is richer (children, subscriptions, trials, invoices, drafts, payments, credit notes) and the subscription chatter includes its lessons.

**F9 — Background work is attributed to the machine.** Posting, lesson generation and scheduled subscription changes run as `cron:`/`job:`, which is correct for the audit row but means those chatter lines read "النظام". The originating person is not carried into those entries.

**F10 — A few writes bypass the audit row entirely.** 25 `prepare()` statements build INSERT/UPDATE/DELETE outside `tx.run`: engine internals (`tx.ts`, `outbox.ts`, `jobs.ts`), the redaction job (`audit-redaction.ts`), the derived `reconciliation_issues` rebuild (`reconciliation-issues-store.ts:49,91,96`, rebuilt from views on purpose) and the settings counters (`:82,234,285`), plus four business-relevant ones with no audit row: portal session revocation (`portal/service.ts:88`), portal login attempts (`:153`), `respondio_credentials.last_webhook_rejected_at` (`conversations/webhook.ts:22`), and the `tasks` rewrites in `alerts.ts:57` / `dead-event-alerts.ts:17` (the alerts themselves do write an audit row).

## The matrix

Cell codes: **W** writer exists · **A** actor recorded · **D** before/after: **F** full field diff, **P** partial, **N** none · **R** what the shared chatter shows today: **Y** text line, **G** generic "تحديث على السجل", **H** hidden by the screen's own filter, **N** no chatter type at all.

| Entity | Routes with an audit writer | A | D | R | Missing cell |
|---|---|---|---|---|---|
| invoices | create (issue), update (status), void, return_to_draft, reissue, review, payment_reversal, credit_note, credit_application | ✔ | P | H | creation event without creator (F4); update/void hidden on the invoice screen; status-only diff; `before.status` hardcoded on void |
| invoice_drafts | create, delete (soft), history rows | ✔ | P | G | no `update` action; edits create a new id; history rows out of scope |
| invoice_lines | create | ✔ | N | N | line-level changes never reach the invoice chatter |
| payments | create | ✔ | N | Y | after-only; no `update` |
| payment_allocations | create | ✔ | N | Y | after-only |
| payment_reversals / payment_allocation_reversals | create, reverse | ✔ | N | N | visible only as `invoices.payment_reversal` |
| credit_notes | create, update (reference), history (draft/confirmed/voided) | ✔ | P | G | lifecycle lives in `credit_note_history`, out of scope |
| credit_applications | apply | ✔ | N | N | shown only as `invoices.credit_application`, generic text |
| expenses | create, history (draft/confirmed/cancelled/voided), payments (pay) | ✔ | N | N | no chatter type; no before; statuses are the action names |
| families | create, update, merge, merged_into, anonymize, opt_out, ads_opt_out, priority_suggested | ✔ | F | Y/G | 5 of 8 render generic |
| children | create, update, delete, anonymize | ✔ | F | Y/G | update/delete/anonymize render generic |
| subscriptions | create, pause, resume, stop, change_close, generate_lessons, merge, anonymize, scheduled change (schedule/cancel/apply) | ✔ | P | Y/G | 6 of 10 generic; cron-attributed |
| trials | create, reschedule, cancel, attendance, group, offer, report, merge, anonymize | ✔ | P | Y/G | 7 of 9 generic |
| teachers | create, update, default_join_url, emergency_suspend, lift, anonymize | ✔ | P | Y/G | 3 of 6 generic |
| staff_members | create, revise, anonymize | ✔ | F | N | no chatter type |
| payroll_payments / staff_payroll_payments | pay | ✔ | N | N | no chatter type; no before/after |
| users (roles) | create, update (name/role/email/active), login, password_change, totp_*, reset | ✔ | F | N | no chatter type |
| settings | update (9 sites, 6 with before) | ✔ | P | N | no chatter type |
| period_lock_actions | close, reopen (before+after) | ✔ | F | N | no chatter type |
| reconciliation_issues | derived table; acceptances + recompute are audited | ✔ | P | N | no chatter type; per-item acceptances only |
| journal_entries / journal_lines | create, post | ✔ | P | N | no chatter type |
| lessons | create, generate, reschedule, cancel, attendance, substitute, merge, stop, drop_future, status_correction, backfill, activate, join_url, anonymize | ✔ | P | N | only visible as a child of the subscription |

### Counts

| Measure | Count |
|---|---|
| Audit write sites / distinct pairs / entities | 411 / 339 / 122 |
| Write routes | 230 |
| Chatter entity types | 9 |
| Pairs that can reach a chatter at all | 46 of 339 (13.6%) |
| Of those, rendered with a real label | 28 of 46 |
| Of those, rendered as a generic sentence | 18 of 46 |
| Distinct action names with an Arabic label | 30 of 155 |
| Pairs that render a field diff | 0 |
| `create` pairs / ones that name the creator | 86 / 0 |
| `update` pairs / ones with a before snapshot | 19 / 19 (invoices `update` records `{status}` only; void records a hardcoded prior status) |

## Phase 2 — closing the gaps in the shared layer

Shape of the audit record after this work (unchanged table, no rewrite of history):

```
actor     user:<id> | service:… | handler:… | job:… | cron:…     (already there)
entity    table name                                             (already there)
action    business verb, one per route                           (already there)
before    {field: value} for the fields that changed             (already there for updates; to be completed)
after     {field: value} for the fields that changed
reason    human-readable reason where a route has one            (already there)
```

The chatter renders every row through one path: `action label` + `actor name` + `field diff` ("من X إلى Y") + reason. No screen supplies text, labels or field names.

Files to add:

| File | Purpose |
|---|---|
| `src/shared/audit-diff.ts` | one function `diffMeta(entity, action, before, after)` returning the `MetaField[]` the component already understands, plus value formatting (minor units → money, enums → Arabic, booleans, null → "—") |
| `src/shared/audit-fields.ts` | `FIELD_LABELS[entity][field]` — the only place a field name becomes Arabic |
| `migrations/0202_chatter_entity_scope.sql` | rebuild `entity_messages` with the widened `entity_type` CHECK, plus a covering index for the merged timeline query |

Files to change:

| File | Change |
|---|---|
| `src/contracts/chatter-access.ts` | extend `ENTITY_TYPES` + `CHATTER_DOMAIN` (expense, payroll_payment, staff_member, user, settings, period_lock, reconciliation_item, refund, journal_entry, lesson) |
| `src/modules/chatter/service.ts` | select `before_json`/`after_json`/`reason` in the audit branch, build `meta` through `audit-diff`, one `auditBody()` that names the actor, entity→table map as a single source, child-document scope per type |
| `src/modules/chatter/ui/Chatter.tsx` | render `meta` for every row; drop the "hide system rows when extra exists" branch |
| `src/shared/audit-labels.ts` | complete the 125 missing action labels; keep the noise filter |
| `src/modules/billing/invoice-issuance.ts` | creation event that names the creator (draft creator when issued from a draft, issuer always); the audit `create` row carries both |
| `src/modules/billing/invoice-page.ts` | stop returning `chatter`/`activity` for the chatter (the ledger-audit endpoint stays for the accounts screen) |
| `src/modules/billing/ui/invoice/InvoicePageScreen.tsx` | drop `chatterExtra`; mount the shared chatter only |
| `src/modules/billing/ui/LedgerAudit.tsx` | stays as the accounts audit screen; no longer feeds the invoice chatter |
| `src/modules/billing/expenses.ts` | `stageExpenseHistory` writes before (previous version) and after |
| `src/modules/billing/invoice-lifecycle.ts` | void/return_to_draft records the real previous status instead of a hardcoded `'open'` |
| `src/modules/billing/credit-notes.ts`, `invoice-drafts.ts`, `payments` writers | before/after on the remaining partial cells |

Commit order (smallest first, each one green on its own):

1. Creation event with the creator for invoices (issuance + service + component render of `meta`).
2. Field diff rendering for every entity that already records before/after (families, children, users, teachers, staff) — one component change plus `audit-diff.ts`.
3. Invoices: remove the per-screen timeline, real before/after on update and void.
4. Widen the chatter to expenses, payroll, staff, users, settings, period close, reconciliation (migration + contracts + domain map).
5. Complete the action labels and field labels.
6. Fill the remaining writer gaps (expenses history, credit note lifecycle, draft edits, payment revisions).

Append-only is untouched: no existing `audit_log` or `entity_messages` row is rewritten or deleted; the only schema change is the CHECK widening on a new table copy.

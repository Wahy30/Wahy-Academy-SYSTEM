# Finance decisions, 29 Nov 2026 (Ahmed) and what was built

Branch `pilot/claude-finance-decisions-1`. Test environment only; fake data. Accountant and legal review come later, when real data starts (Ahmed, item 7).

| # | Ahmed's answer | Built |
|---|---|---|
| 1 | Prices are confirmed inside the system, with a place to set packages and prices | Packages and prices screen (`/billing/prices`), package on/off (`PATCH /subscriptions/packages/:id`). Price confirmation stays owner-only. |
| 2 | Sibling discount: percent and fixed both available, value from settings | `finance.sibling_discount_*` settings (DECISIONS Q39), prefilled per line on the invoice screen; a manual edit wins for that line. |
| 3 | Discount limits set by the administration from settings | `finance.invoice_discount_cap_bps` / `_owner_cap_bps` (Q38) on the new finance settings screen; every change needs a reason and lands in `settings_change_history`. |
| 4 | Closed months: engineer's call | See "Closed months" below. |
| 5 | Red accounting tests: engineer's call | See "Accounting release gate" below. |
| 6 | Payroll controlled by someone in the administration | `POST /billing/payroll/:id/payments` (owner/admin, gate PW) plus a "record payment" form on the payroll detail screen. Manual record only; nothing transfers money. |

## Closed months

Rule: a closed month never changes, and neither do the cumulative balances of any closed month.

- A journal can post only into a month that is open **and has no closed month after it** (`isPeriodLocked`, `stageJournal`, DB trigger `ledger_journal_later_period_guard`, migration 0083).
- A late entry (payment received in a closed month, deferred expense/payroll/ad spend) keeps its real date on the source row and posts on the first day of the first month after the **last** closed month, with its existing deferral record ("late" marker). `ledger-deferral.ts`.
- The DB deferral guards (0053, 0057, 0059) now check "month after the last closed month" instead of "every month in between is closed" (migration 0084). The SQL mutation oracles in `test/accounting-review-3-migration-mutations.test.ts` and `test/accounting-review-5-constraint-coverage.test.ts` were updated to the new clause; the zero-month and locked-target guards became redundant with it and are now checked as blocked only.
- Reopening an earlier month while a later month is closed is still allowed, but that month takes no postings until the later month is reopened too. Refusals say "a later accounting period is closed".
- Close and reopen stay owner-only, service-level only (no HTTP route yet). A written reason for reopening is planned with the month-close screen, which comes with ledger activation (all ledger sources are still off by default).

## Accounting release gate (`vitest.accounting-release.config.ts`)

Before: 11 red. After: 8 red, 41 green.

Fixed on this branch:
- **AC-07** legacy `issueInvoice` in a closed month is refused atomically ("invoice accounting period is closed").
- **AC-10, AC-20** later closed months keep their cumulative balances (rule above).

Left red on purpose, for the accountant review (none is a data leak; each fails closed today):
- **AC-04** teacher reading own payroll through the admin service. Teachers already read their own payroll through `GET /billing/payroll/mine`, scoped in SQL; the admin service correctly refuses them.
- **AC-05, AC-11** payment correction and credit application after credit notes. Needs a reviewed correction procedure from an accountant.
- **AC-06** refund recorded while the refund ledger source is off. That is the current pre-ledger mode for payments and refunds alike; turning sources on is part of ledger activation.
- **AC-08** a second invoice in another currency for the same family and month. Kept refused: one invoice per family per month is simpler for families.
- **AC-09** overlapping payroll in two currencies for the same teacher. Kept refused for the same reason.
- **AC-24** a partly credited invoice still owes money after its due date, so it is still overdue. The proposal to suppress it is not adopted.
- **OD-05** preapproved-map health check (attribution, not finance). Separate owner decision.

# H1 — Backend architecture review baseline
Date: 2026-12-06. Read-only source review at `fda276e904433048b6c110d781af2f036179cb30` (integration). Not a security certification or phase closure. No executable files, permissions, SQL, migrations, deployment or financial rules changed.

## Observed runtime structure
- `src/worker/modules.ts` registers 16 modules; `src/contracts/module.ts` declares route permissions, table ownership, append contracts, event names, jobs, audit and transaction APIs.
- `src/worker/registry.ts` rejects duplicate modules/routes/table owners, unknown permissions/guards/events, missing handlers and mismatched declared appenders. A declared appender is not proof every call site uses it.
- `src/worker/app.ts` lines 85–169: principal resolution, signed-webhook guard precedence, CSRF, RBAC, route-bound Tx, bounded body validation, handler and uncommitted-write rejection. GET Tx is read-only. Body policy currently contains route-specific branches.
- `src/worker/rbac.ts` lines 6–19: user grants (when present), default role scopes otherwise; service tokens require explicit scope and cannot administer users. Resource-level ownership is still a domain responsibility, not proved by route-level permission.
- `src/worker/tx.ts` lines 11–106, 229–253: write-target/table checks, infrastructure exclusion, required audit, read-only guard and atomic batch. `writable()` includes declared appends; owner-function-only use requires additional call-site review. Do not tighten this runtime until existing appender cases are inventoried and tested.
- `src/contracts/{expense,payroll,ad-spend}-access.ts` are existing domain-policy seams; prefer these over duplicating role predicates.
- Existing tests include `test/role-permissions.test.ts`, `test/privacy-registry.test.ts`, `test/schema-audit-fields.test.ts`, `test/security-headers.test.ts`, `test/accountant-access.test.ts` and finance route tests. Test presence is not test execution.

## Module inventory
Source: each registered module's module.ts. Route numbers are lexical method declarations only (not evaluated runtime counts); table names are string literals in first tables array, not a schema reconciliation. Generated/spread declarations and dynamic definitions require runtime inspection.
| Module | Source | Literal GET / other | Literal declared table names | Appends marker |
|---|---|---:|---|---|
| core | [module.ts](../src/modules/core/module.ts) | 14 / 31 | settings, settings_change_history, jobs, events, event_handlers_done, audit_log, audit_redactions, users, user_sessions, api_tokens, login_attempts, imports, import_rejections, drive_credentials, password_reset_codes, academy_assets | none detected |
| families | [module.ts](../src/modules/families/module.ts) | 14 / 29 | families, family_contacts, family_stage_events, children, qualification_answers, family_objections, ads_attribution, preapproved_map, referrals, referral_asks, testimonial_consents, import_family_rows, import_child_rows, old_chat_batches, old_chats, opt_out_suppression | none detected |
| pipeline | [module.ts](../src/modules/pipeline/module.ts) | 3 / 1 | stage_history | none detected |
| teachers | [module.ts](../src/modules/teachers/module.ts) | 8 / 9 | teachers, teacher_availability, teacher_rates, teacher_suspensions, import_teacher_rows | none detected |
| trials | [module.ts](../src/modules/trials/module.ts) | 3 / 7 | trials | none detected |
| tasks | [module.ts](../src/modules/tasks/module.ts) | 2 / 4 | tasks, notification_queue, task_write_requests | none detected |
| subscriptions | [module.ts](../src/modules/subscriptions/module.ts) | 10 / 18 | packages, subscriptions, schedules, lessons, lesson_conflicts, import_subscription_rows, progress_reports | none detected |
| reports | [module.ts](../src/modules/reports/module.ts) | 13 / 0 | daily_stats | none detected |
| meta | [module.ts](../src/modules/meta/module.ts) | 5 / 11 | ad_spend_daily, integration_credentials, meta_capi_credentials, meta_events, meta_audience_runs, meta_audience_members, meta_pending_removals | none detected |
| billing | [module.ts](../src/modules/billing/module.ts) | 55 / 71 | departments, staff_members, staff_payroll_documents, staff_payroll_history, staff_payroll_payments, price_list, invoices, family_name_hides, invoice_lines, payments, payment_posting_deferrals, refund_posting_deferrals, payment_allocations, payment_requests, payment_request_allocations, payment_rejection_reasons, invoice_issuances, refund_approvals, refund_approval_cancellations, refund_cancellations, refund_cancellation_receipts, credit_lot_restores, account_reconciliations, refunds, ledger_accounts, financial_categories, financial_category_history, financial_source_types, period_locks, period_lock_actions, journal_entries, journal_lines, invoice_reviews, invoice_drafts, invoice_draft_lines, invoice_draft_history, invoice_notes, credit_notes, credit_note_history, credit_ledger, payment_reversals, payment_allocation_reversals, payment_reversal_receipts, credit_applications, ad_spend_accounts, ad_spend_account_history, ad_spend_observations, ad_spend_entries, ad_spend_postings, expenses, expense_history, expense_payments, payroll_documents, payroll_history, payroll_payments, invoice_draft_requests, exchange_rates, fx_conversion_rates, fx_source_settings, invoice_opening_balances | yes |
| conversations | [module.ts](../src/modules/conversations/module.ts) | 7 / 13 | respondio_credentials, message_templates, segments, broadcasts, message_log, whatsapp_windows, broadcast_recipients | none detected |
| assistant | [module.ts](../src/modules/assistant/module.ts) | 5 / 5 | assistant_drafts, assistant_usage, assistant_chats | none detected |
| paylinks | [module.ts](../src/modules/paylinks/module.ts) | 2 / 6 | paypal_credentials, payment_links | none detected |
| email | [module.ts](../src/modules/email/module.ts) | 2 / 8 | gmail_credentials, email_templates, email_log | none detected |
| portal | [module.ts](../src/modules/portal/module.ts) | 3 / 4 | portal_logins, portal_sessions | none detected |
| chatter | [module.ts](../src/modules/chatter/module.ts) | 1 / 2 | entity_messages, entity_activities | none detected |

## Remaining review gates (not findings of exploitable defects)
| Priority | Review | Required evidence |
|---|---|---|
| H2 | Resolve actual route graph, permission scopes and resource ownership | buildRuntime on registered modules; route/handler/role matrix including own vs all, human vs service, direct request tests |
| H3 | Write ownership and audit | inventory raw D1 writes vs approved infrastructure exceptions; prove appender callers, audit on success and rollback on conflict |
| H4 | Transactions, accounting and concurrency | review financial services, idempotency, period lock, maker/checker, currency isolation, reversal, atomic rollback; no accounting policy changes without approval |
| H5 | Shared input/error policy | inventory body-media exceptions and duplicated validators; preserve guard precedence and error contracts before extraction |
| H6 | Outbox/jobs/privacy | review retry/deduplication, lease, handler commit ownership, personal field redaction and outbound permissions |
| H7 | Performance/schema | inspect migrations, FK/index/trigger/view inventory, query plans and bounded pagination; no migration without explicit approval |
| H8 | Closure | independent review, full CI and worker shards on final SHA; document outstanding exceptions and staging QA |

H1 only reads central runtime sources and registered module declarations. It does not read every handler/service, execute D1, test production, certify authorization, or approve merging. No high-severity defect is asserted from static markers alone.

## H2a — executable route-level matrix
Added `test/architecture-route-matrix.test.ts` against `buildRuntime(MODULES)` and every registered route. Checks unique method/path, actual handler binding, declared public guard, default grants for every role, explicit empty effective grants, anonymous requests, service scopes and human-only user administration. This is a route-level authorization matrix, not an HTTP/CSRF or resource-level own/team/active_only proof. No policy was changed. CI must verify the new test; H2 resource access, H3–H7 and independent review remain open.

## H3/H6 — transaction, outbox and job source review (candidate continuation)
Inspected src/worker/tx.ts, outbox.ts, jobs.ts, cron.ts, privacy.ts, personal-fields.ts, audit-reason.ts and audit-redaction.ts at d2bce2a8d101f734572de855253731f63b8022fb. Observations below are source review, not reproduced incidents.
| Area | Evidence | Remaining action |
|---|---|---|
| Transaction guards | tx.ts:117–147, 229–263: guarded SELECT before/after writes, batch, conflict translation and runtime-only commit | Verify all finance paths use the appropriate guards; inspect raw D1 writes and approved appender exceptions |
| Event delivery | outbox.ts:51–59 lease; 63–86 completion marker committed with effects; 93–117 lease-conditional final status/backoff | Existing outbox, backoff and poison tests; test long-running external provider effect and replay independently; database dedup is not proof of exactly-once network delivery |
| Job progress | jobs.ts:52–67 cursor/progress/attempt fence; 73–76 no-progress detection; 102–121 guarded failure commit; reapExpiredLeases | Existing job fence/cron/run-once tests; inspect payload validation and provider-side idempotency |
| Malformed job payload | jobs.ts:42–49 parses JSON after lease acquisition but before try at line 69 | Reproduce with synthetic malformed fixture, inspect DB constraints first, then decide whether parsing must enter guarded failure path. Do not assert existing corrupt rows or change retry policy based on source alone. |
| PII | tx.ts:150–195 rejects known personal field keys; event strings get extra lexical validation; privacy registry and audit-redaction enforce recorded field policies | Review job payload/error strings and redaction coverage per event/job; key matching alone does not prove absence of personal data. No real payloads or customer data inspected. |
| Infrastructure exceptions | tx.ts:223–226 addInfra accepts prepared statements; cron/outbox/job/redaction own direct D1 writes | Inventory callers and document exact approved exceptions; no broad runtime tightening before evidence |

Relevant existing test files: test/accounting-aud-011b-job-fence.test.ts, test/jobs-cron.test.ts, test/jobs-run-once.test.ts, test/outbox.test.ts, test/outbox-backoff.test.ts, test/outbox-poison.test.ts, test/privacy-registry.test.ts, test/audit-redaction-strict.test.ts. H2a matrix is green on its own head; H3–H7 remain open until call-site and test evidence is complete.

## H2b — effective grant coverage and resource-policy evidence inventory
Reviewed current candidate b96bda41a476068e6e45eea64b9ab007f2671c87. Added route-level regression coverage of explicitly granted scopes (all, own, team, active_only), explicit replacement of defaults for every registered protected permission and public authorization behavior. A middleware authorization result is not proof that a domain query applies that scope; the test deliberately does not assert that every override is administratively configurable or that the full handler is authorized.

Inspected resource-level tests: sales-own-scope.test.ts (subscription/lesson/report reads, reassignment and denied report mutations); limit-scope.test.ts (canonical limits and assigned-family payment requests); referral-scope.test.ts (both endpoints, missing vs outside scope, commit-time assignment conflict and unchanged rows); billing-requests-mine.test.ts (creator restriction, separate principals, redaction, cursor/query boundaries and read-only snapshots); rbac.test.ts (route-level, CSRF and service requests); accounting-aud-011b-job-fence.test.ts (stale lease cannot overwrite winning progress/effects); chatter.test.ts (domain permission denial, append-only/tombstones and cursor). Existing tests are useful but not exhaustive; resource-level authorization across the full domain graph requires separate security review and closure. No permission policy, worker, database or migration changes in H2b. Sensitive findings must be handled privately rather than published as failing probes in a public repository.

## H3–H7 — existing executable evidence and shared input contract (incremental)
Reviewed exact candidate 4faff8f1109effc88546c34c5f4e4495facbc337. The 48 worker shards, web suite and typecheck all passed (47639146875); CI 47639146887 passed. Reviewed shared body.ts and app.ts: byte caps are per policy; UTF-8 is fatal; duplicate decoded keys and payment numeric lexemes are checked; parsing is cached per Request and policy, while the original stream is retained. Existing tests body-parser.test.ts, body-guard-order.test.ts, bodyless-post-http.test.ts and input-hardening.test.ts cover HTTP routes, guard precedence, media, limits, bodyless actions and absence of writes. Added body-policy-contract.test.ts for request/policy isolation, nested key handling, original stream retention and exact UTF-8 byte boundaries. No parser behavior changed.

| Gate | Existing test evidence inspected | Not yet established |
|---|---|---|
| H3 | ledger-posting-atomicity.test.ts: failed second line insert leaves neither entry nor lines | Complete raw-write and appender call-site inventory |
| H4 | billing-payment-idem.test.ts: reservation and replay across routes; billing-payment-reversal-race.test.ts: competing reversal, period-close race, actor/key replay; billing-closed-period-payment.test.ts: closed period rejection; billing-expense-maker-checker-bypass.test.ts: missing actor, version and transition guards; refund-allocation-reservation.test.ts: allocation reservation and cancellation | Complete financial route-by-route policy, currency and concurrency review |
| H5 | Shared reader and existing HTTP tests above; added direct parser regression cases | Full inventory of domain-specific validators and response contracts |
| H6 | Previously reviewed lease, outbox and privacy coverage | Private domain authorization review, job payload and external delivery guarantees |
| H7 | migration-idempotent.test.ts: tracked replay and schema preservation; accounting-review-3-allocation-audit-exists-index.test.ts: expression-index query plan | Full FK/index/trigger inventory, query plans and cursor/limit evidence on every list |

These tests document specific invariants, not full H closure or production certification. No worker, contract, accounting rule, migration or access policy changes.

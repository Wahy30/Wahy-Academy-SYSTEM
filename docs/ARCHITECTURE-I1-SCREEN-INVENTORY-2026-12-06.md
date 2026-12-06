# I1 — Global screen migration inventory
Date: 2026-12-06. Integration baseline `fda276e904433048b6c110d781af2f036179cb30`. Inventory for migration, not proof of compliance. No runtime changes, merge or deployment.

## Coverage and meaning
- Registry: `src/web/access.ts:PAGES`; render mapping: `src/web/App.tsx:PageContent`.
- 40 registered route keys, 39 distinct mapped top-level source files, all 39 top-level source files inspected for direct usage (I2a). Shared Payroll component has separate route modes. Routes are not unique screens.
- Authenticated routes are wrapped by ShellBar and PanelHost in App. Launcher intentionally has no rendered control panel.
- Markers below are direct lexical usage only, not descendant coverage. A missing marker does not prove absence, a present marker does not prove every branch uses it. Direct file coverage is now complete; descendants and browser states are not yet checked.
- PRs #64–70 remain separate from baseline. Re-inventory on accepted integration SHA before migration.
- Nested record forms, local tabs and dialog flows need separate rows in I2 (invoice detail/drafts, family record, subscription/lesson detail, expense/payroll/ad spend records, reports/settings subviews).

| Route | Arabic label | Direct component/source | Direct markers | State |
|---|---|---|---|---|
| launcher | الأقسام | [AppLauncher](../src/web/AppLauncher.tsx) | none detected | Inventory only; descendant and browser checks pending |
| home | الرئيسية | [Home](../src/web/Home.tsx) | none detected | Inventory only; descendant and browser checks pending |
| decisionMetrics | لوحة القرارات | [DecisionMetrics](../src/modules/reports/ui/DecisionMetrics.tsx) + [WeeklySummary](../src/modules/assistant/ui/WeeklySummary.tsx) | raw table, shared LoadingState, chart component, local inputs / none detected | Inventory only; descendant and browser checks pending |
| reports | التقارير | [Reports](../src/modules/reports/ui/Reports.tsx) | none detected | Inventory only; descendant and browser checks pending |
| families | الأسر | [Families](../src/modules/families/ui/Families.tsx) | ListView, toolbar registration, shared LoadingState | Inventory only; descendant and browser checks pending |
| pipeline | مراحل المبيعات | [Pipeline](../src/modules/pipeline/ui/Pipeline.tsx) | shared LoadingState | Inventory only; descendant and browser checks pending |
| conversations | المحادثات | [Conversations](../src/modules/conversations/ui/Conversations.tsx) | DataTable, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| broadcasts | الإرسال لشريحة | [Broadcasts](../src/modules/conversations/ui/Broadcasts.tsx) | DataTable, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| teachers | المدرسين | [Teachers](../src/modules/teachers/ui/Teachers.tsx) | DataTable, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| trials | التجارب | [Trials](../src/modules/trials/ui/Trials.tsx) | DataTable, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| subscriptions | الاشتراكات | [Subscriptions](../src/modules/subscriptions/ui/Subscriptions.tsx) | shared LoadingState | Inventory only; descendant and browser checks pending |
| lessons | الحصص | [Lessons](../src/modules/subscriptions/ui/Lessons.tsx) | shared LoadingState | Inventory only; descendant and browser checks pending |
| progressReports | تقارير التقدم | [ProgressReports](../src/modules/subscriptions/ui/ProgressReports.tsx) | DataTable, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| tasks | المهام | [Tasks](../src/modules/tasks/ui/Tasks.tsx) | DataTable, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| billing | فواتير الأسر | [Billing](../src/modules/billing/ui/Billing.tsx) | ViewContainer | Inventory only; descendant and browser checks pending |
| billingStatement | كشف حساب الأسرة | [FamilyStatementScreen](../src/modules/billing/ui/FamilyStatementScreen.tsx) | toolbar registration | Inventory only; descendant and browser checks pending |
| corrections | المدينون المتأخرون | [Corrections](../src/modules/billing/ui/Corrections.tsx) | billing Table, local inputs | Inventory only; descendant and browser checks pending |
| issueInvoice | إصدار فاتورة | [IssueInvoice](../src/modules/billing/ui/invoice/IssueInvoice.tsx) | FormViewLayout, FormField, ViewContainer, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| prices | الباقات والأسعار | [Prices](../src/modules/billing/ui/Prices.tsx) | raw table, local inputs | Inventory only; descendant and browser checks pending |
| financeSettings | إعدادات الحسابات | [FinanceSettings](../src/modules/billing/ui/FinanceSettings.tsx) | local inputs | Inventory only; descendant and browser checks pending |
| ledgerReports | تقارير الحسابات وإقفال الشهر | [LedgerReports](../src/modules/billing/ui/LedgerReports.tsx) | billing Table, local inputs | Inventory only; descendant and browser checks pending |
| exchangeRates | أسعار الصرف | [ExchangeRates](../src/modules/billing/ui/ExchangeRates.tsx) | billing Table, local inputs | Inventory only; descendant and browser checks pending |
| ledgerAccounts | شجرة الحسابات | [LedgerAccounts](../src/modules/billing/ui/LedgerAccounts.tsx) | billing Table, local inputs | Inventory only; descendant and browser checks pending |
| ledgerTreasury | الأرصدة والتحويلات | [LedgerTreasury](../src/modules/billing/ui/LedgerTreasury.tsx) | billing Table, local inputs | Inventory only; descendant and browser checks pending |
| fxSettings | مصدر سعر الصرف | [FxRateSettings](../src/modules/billing/ui/FxRateSettings.tsx) | billing Table, local inputs | Inventory only; descendant and browser checks pending |
| aging | أعمار الديون | [AgingReport](../src/modules/billing/ui/AgingReport.tsx) | billing Table, local inputs | Inventory only; descendant and browser checks pending |
| ledgerAudit | سجل المراجعة | [LedgerAudit](../src/modules/billing/ui/LedgerAudit.tsx) | billing Table | Inventory only; descendant and browser checks pending |
| expenses | المصروفات والصرف الإعلاني | [Expenses](../src/modules/billing/ui/Expenses.tsx) | toolbar registration, FormViewLayout, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| adSpend | الصرف الإعلاني | [AdSpend](../src/modules/billing/ui/AdSpend.tsx) | billing Table, local inputs | Inventory only; descendant and browser checks pending |
| payroll | مرتبات المدرسين | [Payroll](../src/modules/billing/ui/Payroll.tsx) | raw table, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| payrollRead | استحقاقات المدرسين | [Payroll](../src/modules/billing/ui/Payroll.tsx) | raw table, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| payrollOwn | مرتباتي | [Payroll](../src/modules/billing/ui/Payroll.tsx) | raw table, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| staff | العاملين | [Staff](../src/modules/billing/ui/Staff.tsx) | billing Table, local inputs | Inventory only; descendant and browser checks pending |
| staffPayroll | مرتبات العاملين | [StaffPayroll](../src/modules/billing/ui/StaffPayroll.tsx) | billing Table, local inputs | Inventory only; descendant and browser checks pending |
| users | المستخدمين | [Users](../src/modules/core/ui/Users.tsx) | DataTable, local inputs | Inventory only; descendant and browser checks pending |
| permissions | صلاحيات الأدوار | [Permissions](../src/modules/permissions/ui/Permissions.tsx) | raw table, toolbar registration, local inputs | Inventory only; descendant and browser checks pending |
| systemHealth | صحة السيستم | [SystemHealth](../src/modules/reports/ui/SystemHealth.tsx) | raw table | Inventory only; descendant and browser checks pending |
| settings | الإعدادات | [Settings](../src/modules/core/ui/Settings.tsx) | raw table, shared LoadingState, local inputs | Inventory only; descendant and browser checks pending |
| imports | الاستيراد | [Imports](../src/modules/imports/ui/Imports.tsx) | local loading text | Inventory only; descendant and browser checks pending |
| account | حسابي | [Account](../src/modules/core/ui/Account.tsx) | local inputs | Inventory only; descendant and browser checks pending |

## Acceptance matrix per route and record/tab variant
| Layer | Required evidence |
|---|---|
| Foundation | Shared tokens, labels, formatting and types; no duplicated invariant |
| L1 | Navbar, control panel, list/kanban, Notebook, fields, dialogs, loading, schedules, charts/settings/documents where relevant |
| L2 | FormViewLayout/FormSheet/Grid/Field/Statusbar/Chatter as appropriate; omit unavailable or unauthorized chatter |
| L3 | Domain-only state, calculations and permissions; no reverse dependency |
| Navigation | Direct URL, refresh, back/forward, correct filters/section and no stale toolbar |
| Responsive | 390/768/1440 and form container 1533/1534; keyboard, no unintended horizontal overflow or lost draft |
| Server | Existing route permission/scope tests; no new accounting/API behavior during UI migration |
| CI | Exact final SHA; build/typecheck/web and worker shards, independent review, screenshot comparison |
| Release | No merge/deploy without separate approval |

## Next work
1. I2: recursively trace local imports, nested records/tabs/dialogs and list adapters; classify N/A, existing shared use, migration needed, blocked and accepted with evidence.
2. I3: migrate in small PRs after B–G contracts are accepted; preserve route/filters/pager, domain guards and accounting data.
3. I4: run registry and route-role/browser coverage on one integration SHA; reconcile phase docs/deployed build. Independent branch CI is not integrated proof.

## Concrete baseline observations
- App.tsx uses a text-only Suspense fallback; shared LoadingState is available. Evaluate D before global adoption (App overlaps progress-report PR).
- FamilyStatementScreen delegates to FamilyStatement; B2 covers five tables on separate branch, not this baseline.
- Pipeline grouped board is B2 work; progress reports and global breadcrumb are separately reviewed in PR #64.
- No production/staging browser tests; no permission or financial changes.

## I2a follow-up
All 24 previously uninspected files were read at the baseline SHA; the table above now records direct markers for every mapped top-level file. Priority migration candidates: legacy DataTable pages (teachers, trials, tasks, conversations, broadcasts, users); domain-specific billing tables and raw tables require row/column, permission and responsive contract review before migration. Home delegates to OwnerDashboard; trials delegate to BookingForm/TrialDetail/TrialSlots; tasks delegate to TaskForms. Do not infer descendant compliance from these direct markers.

## I2b — visual acceptance items from the reported staging QA
External QA report supplied by the owner: 37 routes × 390/768/1440 = 111 screenshots on staging build c9ee080b (not the current candidate). Reported clean chart/settings samples and dialog focus; screenshots and measured DOM have not yet been inspected here. Outstanding visual issues to reproduce on final candidate: invoice toolbar constrained width at 390px; invoice financial table at 768px should have accessible horizontal scroll without hiding monetary columns; breadcrumb section label clipped at 390px. Do not treat corrected duplicate-menu or no-contact-dialog reports as active defects. Central-component correction preferred; validate with real viewport, computed geometry, keyboard/focus, no document-level overflow and intact action/column availability. Form container threshold checks at 1533/1534 remain required. No merge/deploy based on a historical QA result.

## I3b — candidate adoption review, inspected at ab9cdd0f (updated with B7)
The current PageContent and PAGES still cover the same 40 route keys. Rechecked specific descendants and remaining direct table users: InvoicePageScreen (FormViewLayout/FormSheet/FormField/Notebook/Chatter, four document-internal tables), FamilyDetail (FamilyForm/FamilyContacts/FamilyChildren/FamilyQualification/FamilyPhase2), TeacherProfile (TeacherForm/WeeklyAvailability/AvailabilityPreview/SuspendTeacherDialog/TeacherLinkForm/SuspensionHistory), SubscriptionDetail and LessonDetail (domain-specific actions/schedules/forms), ExpenseList (ListView), PaymentRequests (ConfirmDialog/Result), ProgressReports (legacy responsive DataTable; separate PR #64 must be reconciled), DecisionMetrics (chart comparison fallback), Permissions (specialized permission matrix), Payroll (category summary table). B7 now migrates LedgerReports and StaffPayroll, including expandable rows, journal totals and payment history. Purpose-built matrices, document-internal tables, chart fallback tables and category summaries are not automatically equivalent to a paged ListView. Their continued use needs explicit independent review/acceptance, not a blanket compliant status. Nested form, field, action and dialog adoption across all routes is not fully certified. All source markers are lexical, not browser coverage. The current candidate also includes the shared lazy LoadingState and responsive ControlPanel/ListView work; the historical QA images are not final-SHA visual proof.

## Education screens on the candidate branch

| Flow | Shared components adopted | Domain behavior retained |
|---|---|---|
| Subscriptions | Control Panel registration, ListView for packages and weekly schedule, Form View for record details | Package pricing visibility, submitted filters, recurring dates, lifecycle actions |
| Lessons | Control Panel registration and Form View for record details | Submitted filters, opaque cursor, lesson links and mutation handling |
| Teachers | Form View for teacher profile, ListView for weekly availability, availability preview and suspension history | Date and timezone inputs, end-of-day display, permitted edit and suspension actions |
| Trials | Control Panel registration, Form View for trial details, ListView for booking windows and booking review | Booking window bounds, permission gates, review and uncertainty handling |

The table describes adoption in these flows. Nested editor fields, role-by-role browser acceptance and the separate progress report PR remain tracked for review.

## I4 — code inventory after the Claude B–I batch (6 Dec 2026)
Branch `claude/project-thread-7rsmki`, on top of integration `044315a` plus PR #64. 41 route keys now (PR #64 adds `progressReport`). Columns come from a script that follows each route's component and its local imports inside `src/modules` (lexical, not browser proof). Roles are `canOpenPage` evaluated with the default role matrix for each of the seven roles; an owner-edited matrix can change them. "Tabs" and "Dialogs" list the files in that route that use a tab strip (SectionTabs, Notebook/Chatter tabs, tab buttons) or the shared dialog (useConfirm, Dialog, ConfirmDialog). No native confirm/prompt is left in any route.

| Route | Roles that can open (default matrix) | Tabs | Dialogs | Lists / toolbar / form | Status and evidence |
|---|---|---|---|---|---|
| launcher | مالك، إدارة، محاسب، تسويق، مبيعات، تنسيق، مدرس | — | — | — | N/A — icon grid, no list/toolbar by owner decision (5 Dec). Evidence: App.permissions, nav-permission-walk |
| home | مالك، إدارة، محاسب، تسويق، مبيعات، تنسيق، مدرس | — | — | — | Section cards + OwnerDashboard charts; no list. Evidence: owner-dashboard, owner-charts |
| decisionMetrics | مالك، إدارة | — | — | — | Exception: 2-row chart fallback table (key/value), not a list. Evidence: decision-metrics |
| reports | مالك، إدارة، محاسب، تسويق | Reports.tsx | — | ListView | SectionTabs (shared) for report sections; OwnerCharts fallback table = exception (chart alt). Evidence: reports, cursor-pager-section-tabs |
| systemHealth | مالك، إدارة | — | — | ListView | ListView (B6). Evidence: reports-period-health |
| families | مالك، إدارة، محاسب، تسويق، مبيعات، تنسيق | Chatter.tsx | FamilyChildren.tsx, FamilyContacts.tsx, FamilyDetail.tsx, FamilyPhase2.tsx, PaymentForm.tsx | ListView, toolbar, FormView | ListView+toolbar; record: FormView, Chatter tabs, useConfirm dialogs; payment-request history now ListView (B8). Evidence: families, chatter, dialog-migrated-screens, architecture-b8-lists |
| pipeline | مالك، إدارة، محاسب، تسويق، مبيعات، تنسيق | — | — | — | Grouped kanban board (B2); no table. Evidence: pipeline, kanban-board |
| teachers | مالك، إدارة، مبيعات، تنسيق، مدرس | — | SuspendTeacherDialog.tsx, TeacherForm.tsx, WeeklyAvailability.tsx | ListView, toolbar, FormView | ListView + shared toolbar (search, status filter, refresh) — new; profile = record crumb; dialogs useConfirm/Dialog. Evidence: teachers, App.teachers.permissions |
| trials | مالك، إدارة، تسويق، مبيعات، تنسيق، مدرس | — | TrialActions.tsx | ListView, toolbar, FormView | ListView+toolbar; FormView detail; dialog in TrialActions. Evidence: trials, App.trials.permissions |
| subscriptions | مالك، إدارة، مبيعات، تنسيق | — | — | ListView, toolbar, FormView | ListView+toolbar; FormView detail. Evidence: subscriptions.read, App.subscriptions.permissions |
| lessons | مالك، إدارة، مبيعات، تنسيق، مدرس | — | — | ListView, toolbar, FormView | ListView+toolbar; FormView detail. Evidence: subscriptions.lessons |
| progressReports | مالك، إدارة، مبيعات، تنسيق، مدرس | — | ProgressReportPage.tsx | ListView, toolbar | Rebased from PR #64: ListView (responsive), FilterSelect+facets, search and CursorPager in shared toolbar. Evidence: progress-reports-list |
| progressReport | مالك، إدارة، مبيعات، تنسيق، مدرس | — | ProgressReportPage.tsx | toolbar | New route from PR #64: record crumb through shared panel (section › list › report); send via useConfirm. Evidence: progress-report-page, progress-report-crumbs |
| conversations | مالك، إدارة، تسويق، مبيعات، تنسيق | — | — | ListView | ListView; thread detail specialised. Evidence: phase2, list-view |
| broadcasts | مالك، إدارة، تسويق، مبيعات | — | Broadcasts.tsx | ListView | ListView; send confirm via useConfirm. Evidence: phase2, dialog-migrated-screens |
| billing | مالك، إدارة، محاسب | Chatter.tsx, InvoicePageScreen.tsx | InvoiceLifecycle.tsx, OpenInvoice.tsx, PaymentForm.tsx, PaymentRequests.tsx | ListView, toolbar, FormView | ViewContainer + InvoiceList toolbar; payments desktop rows now ListView (B8); invoice document tables = exception (printed document layout). Evidence: billing, invoice-page-screen, invoice-print-pages, architecture-b8-lists |
| billingStatement | مالك، إدارة، محاسب | — | — | ListView, toolbar | ListView + toolbar. Evidence: family-statement |
| prices | مالك، إدارة | — | — | ListView | ListView with price-table adapter (B6). Evidence: prices |
| financeSettings | مالك، إدارة | — | — | ListView | ConfigGroup + ListView. Evidence: finance-settings |
| ledgerReports | مالك، إدارة، محاسب | — | — | ListView | ListView + rowDetail (B7). Evidence: ledger-reports-ui |
| exchangeRates | مالك، محاسب | — | — | ListView | ListView (B4). Evidence: exchange-rates-ui |
| ledgerAccounts | مالك، محاسب | — | — | ListView | ListView (B4). Evidence: ledger-accounts-ui, accounts-tree |
| ledgerTreasury | مالك، محاسب | — | — | ListView | ListView (B5). Evidence: ledger-treasury-ui |
| fxSettings | مالك، محاسب | — | — | ListView | ListView (B6). Evidence: fx-rate-settings-ui |
| aging | مالك، محاسب | — | — | ListView | ListView with footer totals (B6). Evidence: aging-report-ui |
| ledgerAudit | مالك، محاسب | — | — | ListView | ListView (B5). Evidence: ledger-audit-ui |
| corrections | مالك، إدارة | — | Corrections.tsx | ListView | ListView overdue + credit notes (B6); useConfirm for refund cancel. Evidence: corrections-credit-notes, corrections-reversal |
| issueInvoice | مالك، إدارة | Chatter.tsx | — | FormView | FormViewLayout + notebook tabs. Evidence: issue-invoice |
| expenses | مالك، إدارة، محاسب | Expenses.tsx | — | ListView, toolbar, FormView | ListView + toolbar; FormView record; view tabs. Evidence: expenses |
| adSpend | مالك، إدارة، محاسب، تسويق | — | — | ListView | ListView (B3). Evidence: ad-spend-access |
| staff | مالك، إدارة، محاسب | — | — | ListView | ListView (B3). Evidence: staff |
| staffPayroll | مالك، إدارة، محاسب | — | — | ListView | ListView (B7). Evidence: staff-payroll |
| payroll | مالك، إدارة | — | — | ListView | ListView; category summary now ListView with caption adapter (B8). Evidence: payroll, architecture-b8-lists |
| payrollRead | مالك، إدارة، محاسب | — | — | ListView | Same component as payroll, read mode. Evidence: payroll, architecture-b8-lists |
| payrollOwn | مدرس | — | — | ListView | Same component as payroll, own mode. Evidence: payroll, architecture-b8-lists |
| tasks | مالك، إدارة، مبيعات، تنسيق | — | — | ListView, toolbar | ListView + toolbar; assignee list now follows the effective matrix (H). Evidence: tasks, task-assignee-candidates, tasks-assignee-effective-grants |
| users | مالك | — | Users.tsx | ListView | ListView (B5); deactivate via useConfirm. Evidence: users-disable-confirm, users-a11y |
| permissions | مالك | — | — | toolbar | Exception: role × permission edit matrix (checkbox + scope per cell, header with locks) — a pivot editor, not a record list; toolbar registered. Evidence: permissions-screen, permissions-accountant |
| settings | مالك، إدارة | OldChats.tsx, Settings.tsx | — | ListView | SectionTabs; ConfigGroup; stage labels ListView with adapter; panels off billing classes (G). Evidence: finance-settings (G guard), academy-settings |
| account | مالك، إدارة، محاسب، تسويق، مبيعات، تنسيق، مدرس | — | — | — | Own account form; no list. Evidence: account-a11y |
| imports | مالك، إدارة | — | — | — | Wizard; preview/report tables now ListView with import-scroll adapter (B8); lazy fallback LoadingState. Evidence: workflow (imports), architecture-b8-lists |

### Accepted exceptions (kept specialised on purpose)
| Where | Why it is not a ListView | Evidence |
|---|---|---|
| Permissions matrix (`permissions`) | Role × permission editor: every cell is a checkbox plus a scope select, and headers carry lock notes. It is a pivot editor, not a list of records. Toolbar is registered. | permissions-screen |
| Invoice document tables (`billing` → InvoicePageScreen) | Part of the printed invoice layout; the same markup is the print/PDF. | invoice-print-pages, invoice-page-screen |
| Chart fallback tables (DecisionMetrics, OwnerCharts) | Text alternative for a chart (accessibility), two columns, no rows to page or sort. | decision-metrics, owner-charts |
| Imports wizard steps (`imports`) | Mapping and upload steps are a form wizard; only the preview and report tables are lists, and those now use ListView. | workflow (imports), architecture-b8-lists |

### What this batch changed (code only)
- B/D: imports preview/report, payroll category summary, family payment-request history and the desktop half of `ResponsiveRows` moved to ListView with adapters that keep the old wrapper DOM; `ListColumn.cellData` keeps `data-id` on the cell. Teachers list registers search, status filter and refresh in the shared control panel.
- PR #64: merged, migration renamed to `0174_progress_reports_states.sql` (0173 belongs to the notifications bell, already applied on staging). Its page-level breadcrumb is removed; the shared control panel shows section › تقارير التقدم › report through `DETAIL_PARENT`. List uses ListView, FilterSelect/facets, shared search and CursorPager.
- G: settings panels (core, Gmail, email templates, PayPal, integrations overview, academy) use config classes only. The built `index.html` loads `billing.css` after `styles.css`, so the borrowed billing classes resolved to billing.css values; the replacements copy those final values: `config-card` (16px corners, card shadow) for the old `billing-panel`, `config-callout` (12px, neutral-soft) for `billing-notice`, `config-note` and `config-upload` for the invoice classes, and `config-secondary` (same 9px/.45rem .85rem plus the shared !important colours) for `billing-secondary`. ConfigGroup panels keep `config-panel` unchanged.
- H: one rule `canReceiveTasks` for task assignees on the server and in the UI (`GET /users` returns `receives_tasks` from the effective matrix). Progress-report send result moved from a cross-module write to the `progressReport.delivery` event. 0174 gets an index for the send-state filter. Guard test against cross-module writer imports.

### Still open (needs a person or a browser)
- Visual comparison of settings screens against the reference, at 390/768/1440.
- Real-browser checks listed in the thread checklist (family form, read-only shutter, comment draft across widths, lessons across midnight, owner dashboard around Cairo midnight).
- `npm run qa:all` (PR #76) on this branch.
- Migration 0174 is not applied anywhere; it needs Ahmed's approval first.

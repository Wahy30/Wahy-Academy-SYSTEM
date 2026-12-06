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

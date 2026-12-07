import type { Gate } from './perm';

// جدول المسارات — المصدر الوحيد (مواصفة أحمد 7 ديسمبر 2026، «زي أودو»):
// كل سطر = هوية واحدة (صفحة + تاب + سجل)، وفيه: key, path, label, parent, page, tab, record, permission.
// المنيو والتابات والشريط (breadcrumb) والعنوان والصلاحية كلهم بيتولدوا من نفس السطر. ممنوع جدول تاني،
// وممنوع شاشة تكتب نص مسار أو عنوان بإيدها — الشاشة بتقرا السطر الحالي من useRoute().
//
// path: نمط الهاش بالظبط بعد «#/» — `:id` مكان معرّف السجل، و`?tab=` للتاب. هوية السطر = path، ومفيش سطرين بنفس الـpath.
// record: 'id' = السطر محتاج معرّف سجل في الرابط، 'new' = شاشة إنشاء (#/<page>/new)، 'draft' = معرّف في ?draft=.
// subject: السجل «صاحب» السطر (كشف حساب الأسرة: فواتير الأسر › اسم الأسرة › كشف الحساب).
// defaultTab: التاب اللي الصفحة بتفتح عليه من غير ?tab= (الصفحة نفسها = التاب ده في الهوية).
// permission: بوابة إضافية فوق بوابة الصفحة (canOpenPage) — بتتفحص في نفس بوابة الشل، مش جوه الشاشة.
// alias: بند منيو مؤقت باسم مختلف لنفس الهوية (قرار أحمد معلّق على البنود دي) — مش هوية، والشريط/العنوان بيعرضوا السطر الأصلي.
export type RouteRow = {
  readonly key: string;
  readonly path: string;
  readonly label: string;
  readonly page: string;
  readonly parent?: string;
  readonly tab?: string;
  readonly defaultTab?: string;
  readonly record?: 'id' | 'new' | 'draft';
  readonly subject?: true;
  readonly permission?: Gate;
  readonly alias?: string;
};

const ADMINS = ['owner', 'admin'] as const;
const PERIOD_READERS = ['owner', 'admin', 'marketing'] as const;

export const ROUTES = [
  // ---- الشل ----
  { key: 'launcher', path: 'launcher', label: 'الأقسام', page: 'launcher' },
  { key: 'home', path: 'home', label: 'الرئيسية', page: 'home' }, // القسم اسمه «الداشبورد» — العنصر «الرئيسية» عشان مفيش تكرار (QA جيميناي)
  // ---- التقارير ----
  { key: 'decisionMetrics', path: 'decisionMetrics', label: 'لوحة القرارات', page: 'decisionMetrics' },
  { key: 'reports', path: 'reports', label: 'التقارير', page: 'reports', defaultTab: 'funnel' },
  { key: 'reports.funnel', path: 'reports?tab=funnel', label: 'مراحل التحويل', page: 'reports', tab: 'funnel', parent: 'reports' },
  { key: 'reports.hours', path: 'reports?tab=hours', label: 'الساعات والنمو', page: 'reports', tab: 'hours', parent: 'reports' },
  { key: 'reports.stops', path: 'reports?tab=stops', label: 'أسباب التوقف', page: 'reports', tab: 'stops', parent: 'reports' },
  { key: 'reports.weekly', path: 'reports?tab=weekly', label: 'التقرير الأسبوعي', page: 'reports', tab: 'weekly', parent: 'reports', permission: { roles: PERIOD_READERS } },
  { key: 'reports.monthly', path: 'reports?tab=monthly', label: 'تقرير المالك الشهري', page: 'reports', tab: 'monthly', parent: 'reports', permission: { roles: PERIOD_READERS } },
  { key: 'reports.ads', path: 'reports?tab=ads', label: 'الإعلانات (ميتا)', page: 'reports', tab: 'ads', parent: 'reports', permission: { roles: PERIOD_READERS } },
  // ---- المبيعات ----
  { key: 'families', path: 'families', label: 'الأسر', page: 'families' },
  { key: 'families.lost', path: 'families?tab=lost', label: 'عملاء يحتاجون متابعة', page: 'families', tab: 'lost', parent: 'families' },
  { key: 'families.new', path: 'families/new', label: 'إضافة أسرة', page: 'families', record: 'new', parent: 'families', permission: { has: ['families.write'] } },
  { key: 'families.record', path: 'families/:id', label: 'أسرة', page: 'families', record: 'id', parent: 'families' },
  { key: 'pipeline', path: 'pipeline', label: 'مراحل المبيعات', page: 'pipeline' },
  { key: 'conversations', path: 'conversations', label: 'المحادثات', page: 'conversations' },
  { key: 'broadcasts', path: 'broadcasts', label: 'الإرسال لشريحة', page: 'broadcasts' },
  { key: 'trials', path: 'trials', label: 'التجارب', page: 'trials' },
  { key: 'trials.new', path: 'trials/new', label: 'حجز تجربة', page: 'trials', record: 'new', parent: 'trials' },
  { key: 'trials.record', path: 'trials/:id', label: 'تجربة', page: 'trials', record: 'id', parent: 'trials' },
  { key: 'trials.rebook', path: 'trials/:id?tab=rebook', label: 'إعادة حجز التجربة', page: 'trials', record: 'id', tab: 'rebook', parent: 'trials' },
  { key: 'tasks', path: 'tasks', label: 'المهام', page: 'tasks' },
  { key: 'tasks.new', path: 'tasks/new', label: 'إنشاء مهمة جديدة', page: 'tasks', record: 'new', parent: 'tasks' },
  { key: 'tasks.record', path: 'tasks/:id', label: 'تفاصيل المهمة', page: 'tasks', record: 'id', parent: 'tasks' },
  // ---- التعليم ----
  { key: 'teachers', path: 'teachers', label: 'المدرسين', page: 'teachers' },
  { key: 'teachers.new', path: 'teachers/new', label: 'إضافة مدرس', page: 'teachers', record: 'new', parent: 'teachers' },
  { key: 'teachers.record', path: 'teachers/:id', label: 'ملف المدرس', page: 'teachers', record: 'id', parent: 'teachers' },
  { key: 'subscriptions', path: 'subscriptions', label: 'الاشتراكات', page: 'subscriptions' },
  { key: 'lessons', path: 'lessons', label: 'الحصص', page: 'lessons' },
  { key: 'lessons.record', path: 'lessons/:id', label: 'حصة', page: 'lessons', record: 'id', parent: 'lessons' },
  { key: 'progressReports', path: 'progressReports', label: 'تقارير التقدم', page: 'progressReports' },
  // صفحة الكتابة الكاملة (قرار 4: صفحة مش لوحة تحت القايمة): جديد ← ?sub=&month=، موجود ← /:id
  { key: 'progressReport', path: 'progressReport?sub=:sub', label: 'تقرير تقدم', page: 'progressReport', parent: 'progressReports' },
  { key: 'progressReport.record', path: 'progressReport/:id', label: 'تقرير تقدم', page: 'progressReport', record: 'id', parent: 'progressReports' },
  // ---- الحسابات ----
  { key: 'billing', path: 'billing', label: 'فواتير الأسر', page: 'billing', defaultTab: 'invoices' },
  { key: 'billing.payments', path: 'billing?tab=payments', label: 'المدفوعات', page: 'billing', tab: 'payments' },
  { key: 'billing.requests', path: 'billing?tab=requests', label: 'طلبات الدفع المعلّقة', page: 'billing', tab: 'requests', permission: { roles: ADMINS } },
  { key: 'billing.invoice', path: 'billing/:id', label: 'فاتورة', page: 'billing', record: 'id', parent: 'billing' },
  { key: 'billingStatement', path: 'billing/families/:id/statement', label: 'كشف الحساب', page: 'billingStatement', record: 'id', subject: true, parent: 'billing' },
  { key: 'corrections', path: 'corrections', label: 'المدينون المتأخرون', page: 'corrections' },
  { key: 'issueInvoice', path: 'issueInvoice', label: 'إصدار فاتورة', page: 'issueInvoice' },
  { key: 'issueInvoice.family', path: 'issueInvoice/:id', label: 'إصدار فاتورة', page: 'issueInvoice', record: 'id', parent: 'issueInvoice' },
  { key: 'issueInvoice.draft', path: 'issueInvoice/:id?draft=:draft', label: 'تعديل مسودة فاتورة', page: 'issueInvoice', record: 'draft', parent: 'billing' },
  { key: 'prices', path: 'prices', label: 'الباقات والأسعار', page: 'prices' },
  { key: 'financeSettings', path: 'financeSettings', label: 'إعدادات الحسابات', page: 'financeSettings' },
  { key: 'ledgerReports', path: 'ledgerReports', label: 'تقارير الحسابات وإقفال الشهر', page: 'ledgerReports', defaultTab: 'trial_balance' },
  { key: 'ledgerReports.trial_balance', path: 'ledgerReports?tab=trial_balance', label: 'ميزان المراجعة', page: 'ledgerReports', tab: 'trial_balance', parent: 'ledgerReports' },
  { key: 'ledgerReports.income_statement', path: 'ledgerReports?tab=income_statement', label: 'الأرباح والخسائر', page: 'ledgerReports', tab: 'income_statement', parent: 'ledgerReports' },
  { key: 'ledgerReports.cash_movements', path: 'ledgerReports?tab=cash_movements', label: 'حركة النقدية', page: 'ledgerReports', tab: 'cash_movements', parent: 'ledgerReports' },
  { key: 'ledgerReports.balances', path: 'ledgerReports?tab=balances', label: 'الأرصدة', page: 'ledgerReports', tab: 'balances', parent: 'ledgerReports' },
  { key: 'exchangeRates', path: 'exchangeRates', label: 'أسعار الصرف', page: 'exchangeRates' },
  { key: 'ledgerAccounts', path: 'ledgerAccounts', label: 'شجرة الحسابات', page: 'ledgerAccounts' },
  { key: 'ledgerTreasury', path: 'ledgerTreasury', label: 'الأرصدة والتحويلات', page: 'ledgerTreasury' },
  { key: 'fxSettings', path: 'fxSettings', label: 'مصدر سعر الصرف', page: 'fxSettings' },
  { key: 'aging', path: 'aging', label: 'أعمار الديون', page: 'aging' }, // بند م20: تقرير قراءة للمالك والمحاسب
  { key: 'ledgerAudit', path: 'ledgerAudit', label: 'سجل المراجعة', page: 'ledgerAudit' },
  { key: 'expenses', path: 'expenses', label: 'المصروفات والصرف الإعلاني', page: 'expenses' },
  { key: 'adSpend', path: 'adSpend', label: 'الصرف الإعلاني', page: 'adSpend' },
  { key: 'payroll', path: 'payroll', label: 'مرتبات المدرسين', page: 'payroll' },
  { key: 'payrollRead', path: 'payrollRead', label: 'استحقاقات المدرسين', page: 'payrollRead' },
  { key: 'payrollOwn', path: 'payrollOwn', label: 'مرتباتي', page: 'payrollOwn' },
  { key: 'staff', path: 'staff', label: 'العاملين', page: 'staff' },
  { key: 'staffPayroll', path: 'staffPayroll', label: 'مرتبات العاملين', page: 'staffPayroll' },
  // ---- الإعدادات ----
  { key: 'users', path: 'users', label: 'المستخدمين', page: 'users' },
  { key: 'permissions', path: 'permissions', label: 'صلاحيات الأدوار', page: 'permissions', parent: 'users' },
  { key: 'systemHealth', path: 'systemHealth', label: 'صحة السيستم', page: 'systemHealth' },
  { key: 'settings', path: 'settings', label: 'الإعدادات', page: 'settings', defaultTab: 'stages' },
  { key: 'settings.stages', path: 'settings?tab=stages', label: 'أسماء المراحل', page: 'settings', tab: 'stages', parent: 'settings' },
  { key: 'settings.academy', path: 'settings?tab=academy', label: 'بيانات الأكاديمية', page: 'settings', tab: 'academy', parent: 'settings', permission: { roles: ['owner'] } },
  { key: 'settings.operations', path: 'settings?tab=operations', label: 'التشغيل والمتابعة', page: 'settings', tab: 'operations', parent: 'settings', permission: { roles: ADMINS } },
  { key: 'settings.templates', path: 'settings?tab=templates', label: 'قوالب الرسايل', page: 'settings', tab: 'templates', parent: 'settings', permission: { roles: ADMINS } },
  { key: 'settings.integrations', path: 'settings?tab=integrations', label: 'الربط والتكاملات', page: 'settings', tab: 'integrations', parent: 'settings', permission: { roles: ['owner'] } },
  { key: 'settings.backup', path: 'settings?tab=backup', label: 'النسخ الاحتياطي', page: 'settings', tab: 'backup', parent: 'settings', permission: { roles: ADMINS } },
  { key: 'settings.oldChats', path: 'settings?tab=oldChats', label: 'استيراد المحادثات القديمة', page: 'settings', tab: 'oldChats', parent: 'settings', permission: { roles: ['owner'], has: ['imports.oldChats.manage'] } },
  { key: 'imports', path: 'imports', label: 'الاستيراد', page: 'imports' },
  { key: 'account', path: 'account', label: 'حسابي', page: 'account' },

  // ---- بنود منيو مؤقتة بأسماء مختلفة لنفس الهوية (شجرة المنيو المعتمدة 5 ديسمبر) — مستنية قرار أحمد ----
  { key: 'menu.accountsDashboard', alias: 'billing', path: 'billing', label: 'لوحة البيانات', page: 'billing' },
  { key: 'menu.unpaidIssued', alias: 'billing', path: 'billing', label: 'فواتير صادرة غير مسددة', page: 'billing' },
  { key: 'menu.issued', alias: 'billing', path: 'billing', label: 'الفواتير الصادرة', page: 'billing' },
  { key: 'menu.invoiceReminders', alias: 'billing.requests', path: 'billing?tab=requests', label: 'تذكيرات الفاتورة', page: 'billing' },
  { key: 'menu.creditNotes', alias: 'corrections', path: 'corrections', label: 'إشعارات دائنة', page: 'corrections' },
  { key: 'menu.operations', alias: 'ledgerTreasury', path: 'ledgerTreasury', label: 'العمليات', page: 'ledgerTreasury' },
  { key: 'menu.financialReport', alias: 'ledgerReports', path: 'ledgerReports', label: 'التقرير المالي', page: 'ledgerReports' },
  { key: 'menu.accountsSettings', alias: 'financeSettings', path: 'financeSettings', label: 'الإعدادات', page: 'financeSettings' },
  { key: 'menu.accounts', alias: 'ledgerAccounts', path: 'ledgerAccounts', label: 'الحسابات', page: 'ledgerAccounts' },
  { key: 'menu.currency', alias: 'exchangeRates', path: 'exchangeRates', label: 'العملة', page: 'exchangeRates' },
  { key: 'menu.expenses', alias: 'expenses', path: 'expenses', label: 'المصروفات', page: 'expenses' },
  { key: 'menu.payroll', alias: 'payroll', path: 'payroll', label: 'المرتبات', page: 'payroll' },
] as const satisfies readonly RouteRow[];

export type RouteKey = (typeof ROUTES)[number]['key'];
export type Page = (typeof ROUTES)[number]['page'];

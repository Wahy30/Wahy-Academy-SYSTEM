import type { Me, Role } from './api';
import type { PageArgs } from './hash-route';
import type { SectionKey } from './shell/sections';

// جدول المسارات — المصدر الوحيد لهوية المسار واسمه وصلاحيته (م١ من تصميم ٧ ديسمبر 2026).
// كل شاشة بتعلن مسارها هنا مرة واحدة، والتاب بيبقى سطر تحتها بنفس الصفحة: الشريط والعنوان والمنيو
// والصلاحية كلهم بيقروا من نفس السطر. الصفحة نوعها متولّد من الجدول، فمستحيل توجد صفحة من غير مسار.
// الشجرة (مين تحت مين في المنيو) في sections.ts وبتشاور على المسارات بمفاتيحها؛ ممنوع تتكرر هنا.
/** صلاحية تاب واحدة لدور واحد. */
export type TabAccess = 'allow' | 'read' | 'deny';
/** نتيجة السؤال عن دور مش مكتوب في الجدول: لسه قرار مفتوح. */
export type RouteAccess = TabAccess | 'undecided';

export type RouteDef = {
  /** مفتاح ثابت للمسار. المسار الأساسي للصفحة = اسم الصفحة، والتاب = page.tab */
  key: string;
  /** الاسم الوحيد للمسار: الشريط والعنوان الكبير. ممنوع أي شاشة تكتب عنوانها بنفسها (م٣). */
  label: string;
  /** القسم اللي المسار بيتحسب عليه في الشريط والمنيو. */
  section: SectionKey;
  /**
   * الفرق عن الشاشة نفسها: التاب، أو حالة بتغيّر هوية المسار (مسودة/شهر/حالة).
   * القيمة `'*'` معناها «الباراميتر موجود» مهما كانت قيمته (زي رقم المسودة).
   * أي باراميتر مش مكتوب هنا (فلتر/بحث) مابيفرّقش في الهوية.
   */
  args?: PageArgs;
  /** المسار الأعلى في الشجرة. غيابه = مسار من الدرجة الأولى. */
  parent?: string;
  /**
   * صلاحية التاب لكل دور، بثلاث قيم: `allow` مسموح، `read` مسموح للقراءة بس، `deny` ممنوع.
   * دور مش مذكور = قرار لسه مفتوح، مش «ممنوع» — ومش بيتكتب في الجدول لحد ما يتقرر.
   * غياب الحقل كله = صلاحية الصفحة بس (مفيش تاب مميز).
   */
  tabAccess?: Partial<Record<Role, TabAccess>>;
};

// ترتيب المفاتيح هنا هو ترتيب PAGES (اتولّدت منه)، فممنوع إعادة الترتيب من غير قصد.
export const ROUTE_TABLE = {
  launcher: [{ key: 'launcher', label: 'الأقسام', section: 'dashboard' }],
  home: [{ key: 'home', label: 'الرئيسية', section: 'dashboard' }],
  decisionMetrics: [{ key: 'decisionMetrics', label: 'لوحة القرارات', section: 'reports' }],
  reports: [{ key: 'reports', label: 'التقارير', section: 'reports' }],
  families: [
    { key: 'families', label: 'الأسر', section: 'sales' },
    { key: 'families.lost', label: 'عملاء يحتاجون متابعة', section: 'sales', args: { tab: 'lost' }, parent: 'families' },
    { key: 'families.new', label: 'إضافة أسرة', section: 'sales', args: { record: 'new' }, parent: 'families' },
    { key: 'families.record', label: 'أسرة', section: 'sales', args: { record: '*' }, parent: 'families' },
  ],
  pipeline: [{ key: 'pipeline', label: 'مراحل المبيعات', section: 'sales' }],
  conversations: [{ key: 'conversations', label: 'المحادثات', section: 'sales' }],
  broadcasts: [{ key: 'broadcasts', label: 'الإرسال لشريحة', section: 'sales' }],
  teachers: [
    { key: 'teachers', label: 'المدرسين', section: 'education' },
    { key: 'teachers.new', label: 'إضافة مدرس', section: 'education', args: { record: 'new' }, parent: 'teachers' },
    { key: 'teachers.record', label: 'ملف المدرس', section: 'education', args: { record: '*' }, parent: 'teachers' },
  ],
  trials: [
    { key: 'trials', label: 'التجارب', section: 'sales' },
    { key: 'trials.new', label: 'حجز تجربة', section: 'sales', args: { record: 'new' }, parent: 'trials' },
    { key: 'trials.record', label: 'تجربة', section: 'sales', args: { record: '*' }, parent: 'trials' },
    { key: 'trials.rebook', label: 'إعادة حجز التجربة', section: 'sales', args: { record: '*', tab: 'rebook' }, parent: 'trials' },
  ],
  subscriptions: [
    { key: 'subscriptions', label: 'الاشتراكات', section: 'education' },
    { key: 'subscriptions.packages', label: 'الباقات', section: 'education', args: { tab: 'packages' }, parent: 'subscriptions' },
    { key: 'subscriptions.conflicts', label: 'تضاربات الحصص', section: 'education', args: { tab: 'conflicts' }, parent: 'subscriptions' },
    { key: 'subscriptions.new', label: 'إنشاء اشتراك', section: 'education', args: { record: 'new' }, parent: 'subscriptions' },
    { key: 'subscriptions.record', label: 'اشتراك', section: 'education', args: { record: '*' }, parent: 'subscriptions' },
  ],
  lessons: [
    { key: 'lessons', label: 'الحصص', section: 'education' },
    { key: 'lessons.record', label: 'حصة', section: 'education', args: { record: '*' }, parent: 'lessons' },
  ],
  progressReports: [{ key: 'progressReports', label: 'تقارير التقدم', section: 'education' }],
  // ملخص الشهر (٩ ديسمبر ٢٠٢٦): قراءة بس — تابع لقايمة التقارير، والرجوع من الشريط.
  progressMonthly: [{ key: 'progressMonthly', label: 'تقرير التقدم الشهري', section: 'education', parent: 'progressReports' }],
  // ٢٣٩أ (٩ ديسمبر ٢٠٢٦): كشف المدرس الشهري — بند منيو في قسم التعليم (مش تابع لصفحة تانية).
  teacherMonthly: [{ key: 'teacherMonthly', label: 'كشف المدرس الشهري', section: 'education' }],
  // صفحة الكتابة الكاملة: سجل بيتبع قايمة التقارير — والرجوع للقايمة من الشريط نفسه.
  progressReport: [{ key: 'progressReport', label: 'تقرير تقدم', section: 'education', parent: 'progressReports' }],
  // المهام: القايمة والإنشاء والتفاصيل مسارات، والسجل المفتوح هويته في الرابط (#/tasks/<id>).
  tasks: [
    { key: 'tasks', label: 'المهام', section: 'sales' },
    { key: 'tasks.create', label: 'إنشاء مهمة جديدة', section: 'sales', args: { record: 'new' }, parent: 'tasks' },
    { key: 'tasks.detail', label: 'تفاصيل المهمة', section: 'sales', args: { record: '*' }, parent: 'tasks' },
  ],
  billing: [
    { key: 'billing', label: 'فواتير الأسر', section: 'accounts' },
    // التابات: نفس الشاشة، هوية مختلفة. الاسم هنا هو اللي الشريط هيستخدمه لما الشاشة تبطّل تمرر تابها (م٢).
    { key: 'billing.payments', label: 'سجل المدفوعات', section: 'accounts', args: { tab: 'payments' }, parent: 'billing' },
    // الفاتورة المفتوحة سجل: `#/billing/<id>` — الشريط بيقول «فاتورة» مش «فواتير الأسر».
    { key: 'billing.invoice', label: 'فاتورة', section: 'accounts', args: { record: '*' }, parent: 'billing' },
    // مراجعة طلبات الدفع للمالك والأدمن بس — نفس شرط الشاشة (billing/ui/client.ts:29) في مكان الصلاحية الموحد.
    // قرار ٧ ديسمبر ٢٠٢٦: المحاسب بيشوف القايمة للقراءة بس (هو اللي بيسجّل الدفعات، ولو مش شايف المعلّق
    // بيسجّل نفس الدفعة مرتين). المبيعات لسه قرار مفتوح — مش مكتوبة هنا عن قصد.
    // تابين في المنيو بيفلتروا القايمة فعلاً (قرار أحمد 7 ديسمبر 2026): كل واحد ليه رابطه الخاص،
    // ومفيش أكتر من تاب واحد بيتعلّم active. «صادرة غير مسددة» = الحالة صادرة وغير مسددة.
    { key: 'billing.unsettled', label: 'فواتير صادرة غير مسددة', section: 'accounts', args: { document: 'issued', settlement: 'unsettled' }, parent: 'billing' },
    { key: 'billing.issued', label: 'الفواتير الصادرة', section: 'accounts', args: { document: 'issued' }, parent: 'billing' },
    { key: 'billing.requests', label: 'مراجعة طلبات الدفع', section: 'accounts', args: { tab: 'requests' }, parent: 'billing', tabAccess: { owner: 'allow', admin: 'allow', accountant: 'read' } },
  ],
  // مسار الكشف من الراوتر نفسه (قرار أحمد 7 ديسمبر 2026): الشاشة مابتبنيش مسارها بالإيد. القسم «الحسابات»
  // زي باقي شاشات الفلوس، وآخر جزء مطابق لعنوان الصفحة «كشف حساب الأسرة».
  billingStatement: [{ key: 'billingStatement', label: 'كشف حساب الأسرة', section: 'accounts', parent: 'billing' }],
  // قرار ٨ ديسمبر ٢٠٢٦: الشاشة فيها أربع أقسام (الفواتير المتأخرة · عكس دفعة · إشعار دائن · المرتجعات)،
  // واسمها القديم «المدينون المتأخرون» كان بيوصف قسم واحد بس، فاللي بيدوّر على تسجيل مرتجع ما كانش يلاقيها.
  // الاسم بقى «التصحيحات»، ومفتاح المسار ما اتغيرش عشان اللينكات والتيستات.
  corrections: [{ key: 'corrections', label: 'التصحيحات', section: 'accounts' }],
  // مسارين لنفس الصفحة: الإصدار الجديد وتعديل مسودة قائمة — الشريط بيقول انت في أنهي واحد.
  issueInvoice: [
    { key: 'issueInvoice', label: 'إصدار فاتورة', section: 'accounts' },
    // الأب هنا «فواتير الأسر» مش «إصدار فاتورة»: المسودة بتتفتح من القايمة، فالمسار بيقول انت جاي منين.
    { key: 'issueInvoice.draft', label: 'تعديل مسودة فاتورة', section: 'accounts', args: { draft: '*' }, parent: 'billing' },
  ],
  prices: [{ key: 'prices', label: 'الباقات والأسعار', section: 'accounts' }],
  financeSettings: [{ key: 'financeSettings', label: 'إعدادات الحسابات', section: 'accounts' }],
  ledgerReports: [{ key: 'ledgerReports', label: 'تقارير الحسابات وإقفال الشهر', section: 'accounts' }],
  exchangeRates: [{ key: 'exchangeRates', label: 'أسعار الصرف', section: 'accounts' }],
  ledgerAccounts: [{ key: 'ledgerAccounts', label: 'شجرة الحسابات', section: 'accounts' }],
  ledgerTreasury: [{ key: 'ledgerTreasury', label: 'الأرصدة والتحويلات', section: 'accounts' }],
  fxSettings: [{ key: 'fxSettings', label: 'مصدر سعر الصرف', section: 'accounts' }],
  aging: [{ key: 'aging', label: 'أعمار الديون', section: 'accounts' }],
  ledgerAudit: [{ key: 'ledgerAudit', label: 'سجل المراجعة', section: 'accounts' }],
  expenses: [
    { key: 'expenses', label: 'المصروفات والصرف الإعلاني', section: 'accounts' },
    { key: 'expenses.record', label: 'مصروف', section: 'accounts', args: { record: '*' }, parent: 'expenses' },
  ],
  adSpend: [{ key: 'adSpend', label: 'الصرف الإعلاني', section: 'accounts' }],
  payroll: [
    { key: 'payroll', label: 'مرتبات المدرسين', section: 'accounts' },
    { key: 'payroll.record', label: 'استحقاق مرتب', section: 'accounts', args: { record: '*' }, parent: 'payroll' },
  ],
  payrollRead: [
    { key: 'payrollRead', label: 'استحقاقات المدرسين', section: 'accounts' },
    { key: 'payrollRead.record', label: 'استحقاق مرتب', section: 'accounts', args: { record: '*' }, parent: 'payrollRead' },
  ],
  payrollOwn: [
    { key: 'payrollOwn', label: 'مرتباتي', section: 'accounts' },
    { key: 'payrollOwn.record', label: 'استحقاق مرتب', section: 'accounts', args: { record: '*' }, parent: 'payrollOwn' },
  ],
  // م14 (٩ ديسمبر ٢٠٢٦): صفحة أسعار المدرسين — تحت «المرتبات» ومش جوه «استحقاقات المدرسين».
  teacherRates: [{ key: 'teacherRates', label: 'أسعار المدرسين', section: 'accounts' }],
  staff: [{ key: 'staff', label: 'العاملين', section: 'accounts' }],
  staffPayroll: [{ key: 'staffPayroll', label: 'مرتبات العاملين', section: 'accounts' }],
  users: [{ key: 'users', label: 'المستخدمين', section: 'settings' }],
  // مالهاش بند منيو: القسم زي ما هو لحد م٢ (نقلها قسم الإعدادات قرار واجهة مش جزء من م١).
  permissions: [{ key: 'permissions', label: 'صلاحيات الأدوار', section: 'dashboard' }],
  systemHealth: [{ key: 'systemHealth', label: 'صحة السيستم', section: 'settings' }],
  settings: [{ key: 'settings', label: 'الإعدادات', section: 'settings' }],
  imports: [{ key: 'imports', label: 'الاستيراد', section: 'settings' }],
  account: [{ key: 'account', label: 'حسابي', section: 'settings' }],
} satisfies Record<string, readonly RouteDef[]>;

export type Page = keyof typeof ROUTE_TABLE;
export type Route = RouteDef & { page: Page };

const PAGE_KEYS = Object.keys(ROUTE_TABLE) as Page[];

/** كل المسارات، بترتيب الصفحات ثم ترتيب المسارات جوه الصفحة. */
export const ROUTES: readonly Route[] = PAGE_KEYS.flatMap((page) => ROUTE_TABLE[page].map((def) => ({ ...def, page })));

const byKey = new Map(ROUTES.map((r) => [r.key, r]));
export const routeByKey = (key: string): Route | undefined => byKey.get(key);

/** المسار الأساسي للصفحة (اللي من غير تاب) — منه بياخد المنيو والاختصارات اسم الصفحة. */
export const primaryRoute = (page: Page): Route | undefined => ROUTES.find((r) => r.page === page && !r.args) ?? ROUTES.find((r) => r.page === page);

/** قايمة الصفحات: المفتاح والاسم، بنفس ترتيب الجدول. كل صفحة ليها مسار بالبناء. */
export const PAGES: readonly { key: Page; label: string }[] = PAGE_KEYS.map((page) => ({ key: page, label: primaryRoute(page)!.label }));

/** كل باراميتر معلن في المسار لازم يطابق: `'*'` = موجود بس، وغير كده = نفس القيمة. */
const argsMatch = (declared: PageArgs | undefined, args: PageArgs): boolean =>
  Object.entries(declared ?? {}).every(([key, want]) => {
    const got = (args as Record<string, string | undefined>)[key];
    return want === '*' ? !!got : got === want;
  });

/**
 * مطابقة المسار: الأكثر تخصيصًا بيفوز (المسار اللي بيعلن باراميترات أكتر)، والباقي بترتيب الجدول.
 * يعني `{draft: id}` بيلاقي مسار المسودة، ومن غير draft بيلاقي مسار الإصدار الجديد.
 * لو مفيش مطابقة خالص، بنرجع للمسار الأساسي للصفحة.
 */
export function matchRoute(page: Page, args: PageArgs = {}): Route | undefined {
  const hits = ROUTES.filter((r) => r.page === page && argsMatch(r.args, args));
  hits.sort((a, b) => Object.keys(b.args ?? {}).length - Object.keys(a.args ?? {}).length);
  return hits[0] ?? ROUTES.find((r) => r.page === page);
}

/** صلاحية التاب للدور الحالي. `undecided` = الدور مش مكتوب في الجدول (قرار مفتوح). */
export function routeAccess(me: Me, page: Page, args: PageArgs = {}): RouteAccess {
  const def = matchRoute(page, args);
  if (!def?.tabAccess) return 'allow';
  return def.tabAccess[me.user.role] ?? 'undecided';
}

/** اسم الصفحة من غير تاب — للمنيو والاختصارات والمساعد. */
export const pageLabel = (page: Page): string => primaryRoute(page)?.label ?? '';

/** اسم المسار الكامل (بالتاب) — الشريط والعنوان بيقروا من هنا. */
export const routeLabel = (page: Page, args: PageArgs = {}): string => matchRoute(page, args)?.label ?? pageLabel(page);

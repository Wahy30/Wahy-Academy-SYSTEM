import { scopeFor, type Permission } from '../contracts/permissions';
import type { Me } from './api';
import { expenseAllowed } from '../contracts/expense-access';
import { payrollAllowed } from '../contracts/payroll-access';
import { adSpendAllowed } from '../contracts/ad-spend-access';

export const can = (me: Me, permission: Permission): boolean => me.permissions.includes(permission);
export const permissionScope = (me: Me, permission: Permission) => can(me,permission)?(me.scopes===undefined?scopeFor(me.user.role,permission):me.scopes[permission]??null):null;
// UI only: live ledgerAuth additionally verifies an active, non-deleted human actor and a fresh transaction.
// قرار 5 ديسمبر 2026 (فحص QA للمحاسب): البوابة على الصلاحية نفسها مش على اسم الدور — أي دور عنده billing.recordPayment بنطاق all بيفتح الشاشة.
export const ledgerUiGrant = (me: Me): boolean => permissionScope(me,'billing.recordPayment')==='all';
export const expenseUiGrant = (me: Me): boolean => expenseAllowed('write',me.user.role,p=>permissionScope(me,p));
// نفس بوابة السيرفر لعمليات السجل بعد الإنشاء (تعديل/اعتماد/إلغاء/عكس = ledgerAuth: مالك أو أدمن).
export const expenseManageUiGrant = (me: Me): boolean => expenseAllowed('manage',me.user.role,p=>permissionScope(me,p));
export const expenseReadUiGrant = (me: Me): boolean => expenseAllowed('read',me.user.role,p=>permissionScope(me,p));
export const manualAdUiGrant = (me: Me): boolean => ledgerUiGrant(me)&&me.user.role==='owner'&&permissionScope(me,'adSpend.manage')==='all'&&permissionScope(me,'adSpend.read')==='all';
export const PAGES = [
  { key: 'launcher', label: 'الأقسام' },
  { key: 'home', label: 'الرئيسية' }, // القسم اسمه «الداشبورد» — العنصر «الرئيسية» عشان مفيش تكرار (QA جيميناي)
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  { key: 'decisionMetrics', label: 'لوحة القرارات' },
  { key: 'reports', label: 'التقارير' },
  { key: 'families', label: 'الأسر' },
  { key: 'pipeline', label: 'مراحل المبيعات' },
  { key: 'conversations', label: 'المحادثات' },
  { key: 'broadcasts', label: 'الإرسال لشريحة' },
  { key: 'teachers', label: 'المدرسين' },
  { key: 'trials', label: 'التجارب' },
  { key: 'subscriptions', label: 'الاشتراكات' },
  { key: 'lessons', label: 'الحصص' },
  { key: 'progressReports', label: 'تقارير التقدم' },
  { key: 'progressReport', label: 'تقرير تقدم' }, // صفحة الكتابة الكاملة (قرار 4: صفحة مش لوحة تحت القايمة)
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  { key: 'tasks', label: 'المهام' },
  { key: 'billing', label: 'فواتير الأسر' },
  { key: 'billingStatement', label: 'كشف حساب الأسرة' },
  { key: 'corrections', label: 'المدينون المتأخرون' },
  { key: 'issueInvoice', label: 'إصدار فاتورة' },
  { key: 'prices', label: 'الباقات والأسعار' },
  { key: 'financeSettings', label: 'إعدادات الحسابات' },
  { key: 'ledgerReports', label: 'تقارير الحسابات وإقفال الشهر' },
  { key: 'exchangeRates', label: 'أسعار الصرف' },
  { key: 'ledgerAccounts', label: 'شجرة الحسابات' },
  { key: 'ledgerTreasury', label: 'الأرصدة والتحويلات' },
  { key: 'fxSettings', label: 'مصدر سعر الصرف' },
  { key: 'aging', label: 'أعمار الديون' }, // بند م20: تقرير قراءة للمالك والمحاسب
  { key: 'ledgerAudit', label: 'سجل المراجعة' },
  { key: 'expenses', label: 'المصروفات والصرف الإعلاني' },
  { key: 'adSpend', label: 'الصرف الإعلاني' },
  { key: 'payroll', label: 'مرتبات المدرسين' },
  { key: 'payrollRead', label: 'استحقاقات المدرسين' },
  { key: 'payrollOwn', label: 'مرتباتي' },
  { key: 'staff', label: 'العاملين' },
  { key: 'staffPayroll', label: 'مرتبات العاملين' },
  { key: 'users', label: 'المستخدمين' },
  { key: 'permissions', label: 'صلاحيات الأدوار' },
  { key: 'systemHealth', label: 'صحة السيستم' },
  { key: 'settings', label: 'الإعدادات' },
  { key: 'imports', label: 'الاستيراد' },
  { key: 'account', label: 'حسابي' },
] as const;
export type Page = (typeof PAGES)[number]['key'];
export function canOpenPage(me: Me, page: Page): boolean {
  switch (page) {
    case 'home': return true;
    case 'launcher': return true;
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    case 'decisionMetrics': return (me.user.role === 'owner' || me.user.role === 'admin') && permissionScope(me, 'reports.read') === 'all' && permissionScope(me, 'billing.read') === 'all' && permissionScope(me, 'adSpend.read') === 'all';
    case 'reports': return permissionScope(me, 'reports.read') === 'all';
    case 'families': case 'pipeline': return can(me, 'families.read');
    // قرار الإدارة (5 ديسمبر 2026): المحاسب مالوش صلاحية محادثات، فاللينك يختفي عنه بدل ما يفتحله شاشة ممنوعة.
    case 'conversations': return can(me, 'families.read') && me.user.role !== 'accountant';
    case 'broadcasts': return can(me, 'broadcasts.draft');
    case 'progressReports': return can(me, 'progressReports.read');
    case 'progressReport': return can(me, 'progressReports.read');
    case 'teachers': return can(me, 'teachers.read');
    case 'trials': return can(me, 'trials.read');
    // المدرس عنده subscriptions.read بنطاق own — نفس نمط الحصص (7 ديسمبر 2026، QA): all || own.
    case 'subscriptions': { const scope = permissionScope(me, 'subscriptions.read'); return scope === 'all' || scope === 'own'; }
    case 'lessons': { const scope = permissionScope(me, 'subscriptions.read'); return scope === 'all' || scope === 'own'; }
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    case 'tasks': { const scope=permissionScope(me,'tasks.read'); return ((me.user.role==='sales'&&scope==='own')||(['owner','admin','coordinator'].includes(me.user.role)&&scope==='all'))&&permissionScope(me,'families.read')===scope&&permissionScope(me,'teachers.read')==='all'&&permissionScope(me,'subscriptions.read')==='all'; }
    case 'issueInvoice': return (me.user.role==='owner'||me.user.role==='admin')&&permissionScope(me,'billing.read')==='all'&&permissionScope(me,'billing.recordPayment')==='all';
    case 'ledgerAudit':
    case 'ledgerTreasury':
    case 'fxSettings':
    // قرار 5 ديسمبر 2026، تصويت 4-0: دليل الحسابات وأسعار الصرف قراءة للمالك والمحاسب (والإدارة في الأسعار زي ما هي)، والكتابة جوه الشاشة للمالك بس.
    case 'ledgerAccounts': return ['owner','accountant'].includes(me.user.role)&&permissionScope(me,'billing.read')==='all'&&permissionScope(me,'billing.recordPayment')==='all';
    // قرار 5 ديسمبر: المحاسب يقرأ أسعار الصرف، والمالك هو اللي بيكتب. الإدارة وباقي الأدوار مخفيين (والسيرفر بيرفضهم 403).
    case 'exchangeRates': return ['owner','accountant'].includes(me.user.role)&&permissionScope(me,'billing.read')==='all'&&permissionScope(me,'billing.recordPayment')==='all';
    // قرار 5 ديسمبر 2026 (Q53): المحاسب بيقرأ التقارير وحالة الشهر (billing.read + billing.recordPayment)، لكن الإقفال والفتح للمالك — مفتاح billing.periodClose اتشال منه في المصفوفة.
    case 'ledgerReports': return permissionScope(me,'billing.read')==='all'&&permissionScope(me,'billing.recordPayment')==='all';
    // قرار الأغلبية 5 ديسمبر 2026: تقرير أعمار الديون قراءة للمالك والمحاسب بس (نفس بوابة الراوت على السيرفر).
    case 'aging': return ['owner','accountant'].includes(me.user.role)&&permissionScope(me,'billing.read')==='all';
    case 'financeSettings': return (me.user.role==='owner'||me.user.role==='admin')&&permissionScope(me,'settings.manage')==='all';
    case 'prices': return (me.user.role==='owner'||me.user.role==='admin')&&permissionScope(me,'billing.read')==='all'&&permissionScope(me,'billing.recordPayment')==='all';
    case 'billing': return can(me, 'billing.read') && permissionScope(me, 'billing.read') === 'all';
    // نفس شرط شاشة الفواتير بالحرف: الشاشة المستقلة متبقاش أخف من القسم اللي جواه (طلب مراجعة 5 ديسمبر).
    case 'billingStatement': return can(me, 'billing.read') && permissionScope(me, 'billing.read') === 'all';
    case 'corrections': return (me.user.role==='owner'||me.user.role==='admin')&&permissionScope(me,'billing.read')==='all'&&permissionScope(me,'billing.recordPayment')==='all';
    // Phase G: الصرف الإعلاني — الأدوار من contracts/ad-spend-access (المبيعات مستثناة).
    case 'adSpend': return adSpendAllowed('read',me.user.role,p=>permissionScope(me,p));
    case 'expenses': return expenseReadUiGrant(me)||manualAdUiGrant(me);
    // كل صفحات المرتبات بتقرأ من contracts/payroll-access — نفس مفاتيح بوابات السيرفر (PR/PW/PS/PP) حرف بحرف.
    case 'payroll': return payrollAllowed('manage',me.user.role,p=>permissionScope(me,p));
    // منطق أودو (5 ديسمبر): «استحقاقات المدرسين» عرض قراءة مستقله، مش بديل لحساب بيقدر يفتح شاشة المرتبات كاملة.
    // كان فيها استثناء `!canOpenPage('payroll')` فالمالك كان بيشوف بند واحد بس في منيو المرتبات.
    // QA 5 ديسمبر (P1، جيميناي): المحاسب كان شايف «العاملين» و«استحقاقات المدرسين» وبياخد 403 من السيرفر.
    // بوابة السيرفر (PR) بتشترط الدور owner/admin + payroll.read + billing.recordPayment كلهم all — فالصفحة بتتبع نفس الشرط،
    // مش مفتاح payroll.read لوحده (المحاسب عنده payroll.read ومش من حقّه يشوف شاشات المرتبات الإدارية).
    // قرار المالك 6 ديسمبر: المحاسب بيقرأ المرتبات — بوابة PR نفسها بقت بتقبله، فالصفحة بتقبله بنفس السياسة (من غير أي زر إجراء).
    case 'payrollRead': return payrollAllowed('read',me.user.role,p=>permissionScope(me,p));
    case 'payrollOwn': return me.user.role==='teacher'&&permissionScope(me,'payroll.read')==='own';
    // شاشة العاملين: قراءة الدليل لمن عنده payroll.read كامل، والتعديل بيتخفي جوّه الشاشة لغير المالك/الأدمن.
    case 'staff': return payrollAllowed('read',me.user.role,p=>permissionScope(me,p));
    // م230/F4: شاشة مرتبات العاملين — نفس بوابة القراءة (PR)، والمحاسب بيقرأ بس.
    case 'staffPayroll': return payrollAllowed('read',me.user.role,p=>permissionScope(me,p));
    case 'users': return can(me, 'users.manage');
    // شاشة صلاحيات الأدوار (أحمد 6 ديسمبر): المالك بس — نفس صلاحية إدارة المستخدمين.
    case 'permissions': return can(me, 'users.manage');
    case 'systemHealth': return (me.user.role === 'owner' || me.user.role === 'admin') && permissionScope(me, 'system.health') === 'all';
    // شاشة الإعدادات بتتبع بوابة السيرفر مفتاح بمفتاح (QA 5 ديسمبر، عيب ٤): GET/PATCH /settings/config و/settings/labels/:catalog
    // كلهم settings.manage، فالصفحة مقفولة على أي دور مالوش المفتاح بدل ما تفتح وتجيب 403 جواها.
    case 'settings': return permissionScope(me, 'settings.manage') === 'all';
    // حسابي بيفضل مفتوح لكل دور — السيرفر بيحرسه بـaccount.self.
    case 'account': return true;
    case 'imports': return can(me, 'imports.manage') && (me.user.role === 'owner' || me.user.role === 'admin');
    default: return false;
  }
}
export const accessKey = (me: Me): string => JSON.stringify([me.user.role,[...me.permissions].sort(),me.scopes===undefined?null:Object.entries(me.scopes).sort(([a],[b])=>a.localeCompare(b))]);

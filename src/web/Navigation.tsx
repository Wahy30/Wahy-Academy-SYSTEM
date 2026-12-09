import type { Page } from './access';

// تسميات وأيقونات الصفحات — التعريفات نفسها (أي صفحة في أي قسم) مصدرها الوحيد src/web/shell/sections.ts
// (بند 7 من مواصفة أحمد 5 ديسمبر 2026: مصدر مركزي واحد للمنيوهات والصلاحيات، ممنوع تكرار الشجرة).
// القايمة الجانبية القديمة (NAV_GROUPS + مكوّن Navigation) اتشالت: الشريط العلوي هو وسيلة التنقّل الوحيدة.
// أيقونات الأقسام (مجموعة B، قرار المالك): الداكنة على السايدبار الأخضر الغامق، والفاتحة على الكروت الفاتحة. ممنوع أي tint/filter.
export const GROUP_ICONS: Record<string, string> = {
  'الداشبورد': 'dashboard', 'المبيعات والأسر': 'sales', 'التعليم': 'education', 'الحسابات': 'accounting', 'التقارير': 'reports', 'الإعدادات': 'settings',
};
// أداء (٧ ديسمبر): الأيقونة بتتعرض 32px، فبنحمّل نسخة 64px WebP (2x للشاشات الحادة) ~3KB بدل الأصل 512px PNG ~130KB.
// الأصول الـ512 فاضلة في public/nav كمصدر للرسم بس، ومحدش بيطلبها.
export const groupIconSrc = (title: string, variant: 'dark' | 'light') => `/nav/${GROUP_ICONS[title] ?? 'dashboard'}-${variant}-64.webp`;
export const PAGE_ICONS: Record<Page, string> = {
  home: 'home',
  launcher: 'home', decisionMetrics: 'pie', reports: 'chart', families: 'users', pipeline: 'funnel', conversations: 'chat', broadcasts: 'send', progressReports: 'report', progressReport: 'report', progressMonthly: 'report', teacherMonthly: 'teacher', teachers: 'teacher', trials: 'trial',
  subscriptions: 'sub', lessons: 'lesson', tasks: 'task', billing: 'invoice', billingStatement: 'invoice', corrections: 'undo', issueInvoice: 'plus', prices: 'tag', financeSettings: 'sliders', ledgerReports: 'report', exchangeRates: 'tag', ledgerAccounts: 'sliders', ledgerTreasury: 'invoice', fxSettings: 'tag', aging: 'report', ledgerAudit: 'report',
  expenses: 'wallet', payroll: 'cash', payrollRead: 'cash', teacherRates: 'cash', payrollOwn: 'cash', staff: 'users', staffPayroll: 'cash', adSpend: 'wallet', users: 'userCog', permissions: 'userCog', systemHealth: 'pulse', settings: 'gear', imports: 'upload', account: 'user',
};
export { pageLabel } from './routes';

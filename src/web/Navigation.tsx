import { PAGES, type Page } from './access';
import type { Section } from './shell/sections';

// تسميات وأيقونات الصفحات — التعريفات نفسها (أي صفحة في أي قسم) مصدرها الوحيد src/web/shell/sections.ts
// (بند 7 من مواصفة أحمد 5 ديسمبر 2026: مصدر مركزي واحد للمنيوهات والصلاحيات، ممنوع تكرار الشجرة).
// القايمة الجانبية القديمة (NAV_GROUPS + مكوّن Navigation) اتشالت: الشريط العلوي هو وسيلة التنقّل الوحيدة.
// أيقونات الأقسام (مجموعة B، قرار المالك): الداكنة على السايدبار الأخضر الغامق، والفاتحة على الكروت الفاتحة. ممنوع أي tint/filter.
// الأيقونة متربطة بمفتاح القسم (section.icon) مش باسمه العربي — ممنوع منطق على الاسم المعروض.
export const groupIconSrc = (section: Pick<Section, 'icon'>, variant: 'dark' | 'light') => `/nav/${section.icon}-${variant}.png`;
export const launcherIconSrc = (section: Pick<Section, 'icon'>) => `/launcher-icons/${section.icon}.svg`;
export const PAGE_ICONS: Record<Page, string> = {
  home: 'home',
  launcher: 'home', decisionMetrics: 'pie', reports: 'chart', families: 'users', pipeline: 'funnel', conversations: 'chat', broadcasts: 'send', progressReports: 'report', progressReport: 'report', teachers: 'teacher', trials: 'trial',
  subscriptions: 'sub', lessons: 'lesson', tasks: 'task', billing: 'invoice', billingStatement: 'invoice', corrections: 'undo', issueInvoice: 'plus', prices: 'tag', financeSettings: 'sliders', ledgerReports: 'report', exchangeRates: 'tag', ledgerAccounts: 'sliders', ledgerTreasury: 'invoice', fxSettings: 'tag', aging: 'report', ledgerAudit: 'report',
  expenses: 'wallet', payroll: 'cash', payrollRead: 'cash', payrollOwn: 'cash', staff: 'users', staffPayroll: 'cash', adSpend: 'wallet', users: 'userCog', permissions: 'userCog', systemHealth: 'pulse', settings: 'gear', imports: 'upload', account: 'user',
};
export const pageLabel = (page: Page) => PAGES.find(p => p.key === page)?.label ?? '';

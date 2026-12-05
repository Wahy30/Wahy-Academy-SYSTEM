import { Fragment } from 'react';
import { canOpenPage, PAGES, type Page } from './access';
import type { Me } from './api';
import { Icon } from './icons';

// القايمة الجانبية: الصفحات المتاحة للحساب بس، متقسمة أقسام بالترتيب اللي الشغل بيمشي بيه.
export const NAV_GROUPS: { title: string | null; pages: Page[] }[] = [
  { title: 'الداشبورد', pages: ['home'] },
  { title: 'المبيعات والعملاء', pages: ['families', 'pipeline', 'conversations', 'broadcasts', 'trials', 'tasks'] },
  { title: 'التعليم', pages: ['teachers', 'subscriptions', 'lessons', 'progressReports'] },
  { title: 'الحسابات', pages: ['billing', 'corrections', 'issueInvoice', 'prices', 'expenses', 'payroll', 'payrollRead', 'payrollOwn', 'ledgerReports', 'exchangeRates', 'ledgerAccounts', 'ledgerTreasury', 'fxSettings', 'ledgerAudit', 'financeSettings'] },
  { title: 'التقارير', pages: ['decisionMetrics', 'reports'] },
  { title: 'الإعدادات', pages: ['users', 'systemHealth', 'settings', 'imports', 'account'] },
];
// أيقونات الأقسام (مجموعة B، قرار المالك): الداكنة على السايدبار الأخضر الغامق، والفاتحة على الكروت الفاتحة. ممنوع أي tint/filter.
export const GROUP_ICONS: Record<string, string> = {
  'الداشبورد': 'dashboard', 'المبيعات والعملاء': 'sales', 'التعليم': 'education', 'الحسابات': 'accounting', 'التقارير': 'reports', 'الإعدادات': 'settings',
};
export const groupIconSrc = (title: string, variant: 'dark' | 'light') => `/nav/${GROUP_ICONS[title] ?? 'dashboard'}-${variant}.png`;
export const PAGE_ICONS: Record<Page, string> = {
  home: 'home',
  launcher: 'home', decisionMetrics: 'pie', reports: 'chart', families: 'users', pipeline: 'funnel', conversations: 'chat', broadcasts: 'send', progressReports: 'report', teachers: 'teacher', trials: 'trial',
  subscriptions: 'sub', lessons: 'lesson', tasks: 'task', billing: 'invoice', corrections: 'undo', issueInvoice: 'plus', prices: 'tag', financeSettings: 'sliders', ledgerReports: 'report', exchangeRates: 'tag', ledgerAccounts: 'sliders', ledgerTreasury: 'invoice', fxSettings: 'tag', ledgerAudit: 'report',
  expenses: 'wallet', payroll: 'cash', payrollRead: 'cash', payrollOwn: 'cash', users: 'userCog', systemHealth: 'pulse', settings: 'gear', imports: 'upload', account: 'user',
};
export const pageLabel = (page: Page) => PAGES.find(p => p.key === page)?.label ?? '';
export const pageGroup = (page: Page) => NAV_GROUPS.find(g => g.pages.includes(page))?.title ?? null;

export function Navigation({ me, page, onNavigate }: { me: Me; page: Page; onNavigate: (page: Page) => void; onLogout?: () => void }) {
  const grouped = new Set(NAV_GROUPS.flatMap(g => g.pages));
  const groups = [...NAV_GROUPS, { title: 'أخرى', pages: PAGES.map(p => p.key as Page).filter(k => !grouped.has(k)) }]
    .map(g => ({ ...g, pages: g.pages.filter(p => canOpenPage(me, p)) }))
    .filter(g => g.pages.length > 0);
  return <nav aria-label="القائمة الرئيسية">{groups.map(g => <Fragment key={g.title ?? 'top'}>
    {g.title && <div className="nav-group"><img src={groupIconSrc(g.title, 'dark')} alt="" width={24} height={24} aria-hidden="true" /><span aria-hidden="true">{g.title}</span></div>}
    {g.pages.map(p => <button type="button" key={p} className={page === p ? 'active' : ''} aria-current={page === p ? 'page' : undefined} onClick={() => onNavigate(p)}><Icon name={PAGE_ICONS[p]} size={19} />{pageLabel(p)}</button>)}
  </Fragment>)}</nav>;
}

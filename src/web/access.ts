import { scopeFor, type Permission } from '../contracts/permissions';
import type { Me } from './api';

export const can = (me: Me, permission: Permission): boolean => me.permissions.includes(permission);
export const permissionScope = (me: Me, permission: Permission) => can(me, permission) ? scopeFor(me.user.role, permission) : null;
// UI only: live ledgerAuth additionally verifies an active, non-deleted human actor and a fresh transaction.
export const ledgerUiGrant = (me: Me): boolean => (me.user.role==='owner'||me.user.role==='admin')&&permissionScope(me,'billing.recordPayment')==='all';
export const expenseUiGrant = (me: Me): boolean => ledgerUiGrant(me)&&permissionScope(me,'payroll.manage')==='all';
export const manualAdUiGrant = (me: Me): boolean => ledgerUiGrant(me)&&me.user.role==='owner'&&permissionScope(me,'adSpend.manage')==='all'&&permissionScope(me,'adSpend.read')==='all';
export const PAGES = [
  { key: 'home', label: 'الرئيسية' },
  { key: 'families', label: 'الأسر والعملاء' },
  { key: 'pipeline', label: 'إدارة المبيعات' },
  { key: 'funnel', label: 'توزيع العملاء حسب المرحلة' },
  { key: 'followup', label: 'المتابعات اليومية' },
  { key: 'teachers', label: 'المدرسين' },
  { key: 'students', label: 'الطلاب' },
  { key: 'trials', label: 'التجارب' },
  { key: 'subscriptions', label: 'الاشتراكات' },
  { key: 'lessons', label: 'الحصص' },
  { key: 'billing', label: 'الفواتير والمدفوعات' },
  { key: 'expenses', label: 'المصروفات والصرف الإعلاني' },
  { key: 'reports', label: 'التقارير' },
  { key: 'users', label: 'المستخدمين' },
  { key: 'settings', label: 'الإعدادات' },
  { key: 'imports', label: 'الاستيراد' },
  { key: 'account', label: 'حسابي' },
] as const;
export type Page = (typeof PAGES)[number]['key'];
export function canOpenPage(me: Me, page: Page): boolean {
  switch (page) {
    case 'home': return true;
    case 'families': case 'pipeline': return can(me, 'families.read');
    case 'funnel': case 'followup': { const scope=permissionScope(me,'families.read'); return scope==='all'||scope==='own'; }
    case 'teachers': return can(me, 'teachers.read');
    case 'trials': return can(me, 'trials.read');
    case 'subscriptions': return permissionScope(me, 'subscriptions.read') === 'all';
    case 'students': { const scope=permissionScope(me,'subscriptions.read'); return scope==='all'||scope==='own'; }
    case 'lessons': { const scope = permissionScope(me, 'subscriptions.read'); return scope === 'all' || scope === 'own'; }
    case 'billing': return can(me, 'billing.read') && permissionScope(me, 'billing.read') === 'all';
    case 'expenses': return expenseUiGrant(me)||manualAdUiGrant(me);
    case 'reports': return permissionScope(me, 'reports.read') === 'all';
    case 'users': return can(me, 'users.manage');
    // Preserve the authenticated-shell entry points; the API still enforces account.self.
    case 'settings': case 'account': return true;
    case 'imports': return can(me, 'imports.manage') && (me.user.role === 'owner' || me.user.role === 'admin');
    default: return false;
  }
}
export const accessKey = (me: Me): string => JSON.stringify([me.user.role, [...me.permissions].sort()]);

// فلترة شجرة منيو أودو بصلاحيات الدور: أي بند/مجموعة/منيو مش مسموح مايتعرضش في النافبار.
import { describe, expect, it } from 'vitest';
import { MENUS, menusFor, type OdooMenuItem } from '../odoo/menus';
import { canOpenPage, type Page } from '../access';
import type { Me, Role } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';

const me = (role: Role): Me => ({
  user: { id: 'u-' + role, name: 'مستخدم تجريبي', username: 'fictional', role, totp_enabled: true, mfa_required: false },
  permissions: Object.keys(ROLE_GRANTS[role]),
});

const pages = (menus: OdooMenuItem[]): Page[] => menus.flatMap((m) => [
  ...(m.page ? [m.page] : []),
  ...(m.children ? pages(m.children) : []),
]);
const names = (menus: OdooMenuItem[]): string[] => menus.flatMap((m) => [m.name, ...(m.children ? names(m.children) : [])]);

describe('menusFor', () => {
  it('keeps only pages the role can open', () => {
    for (const role of ['owner', 'admin', 'marketing', 'sales', 'coordinator', 'teacher'] as const) {
      const who = me(role);
      const kept = menusFor(MENUS, (p) => canOpenPage(who, p));
      for (const page of pages(kept)) expect(canOpenPage(who, page)).toBe(true);
      // مفيش بند فاضي: كل بند متساب ليه صفحة مسموحة
      const leaves = kept.flatMap((m) => m.children ?? (m.page ? [m] : []));
      expect(leaves.length).toBeGreaterThan(0);
    }
  });

  it('hides owner-only pages from a teacher', () => {
    const teacher = menusFor(MENUS, (p) => canOpenPage(me('teacher'), p));
    expect(names(teacher)).not.toContain('المستخدمين');
    expect(names(teacher)).not.toContain('الاستيراد');
  });

  it('keeps the top menus the owner should see', () => {
    const owner = menusFor(MENUS, (p) => canOpenPage(me('owner'), p));
    expect(names(owner)).toContain('المستخدمين');
    expect(owner.length).toBeGreaterThanOrEqual(5);
  });
});

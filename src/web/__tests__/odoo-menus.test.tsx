// فلترة شجرة منيو أودو: أي بند/مجموعة مش مسموح مايتعرضش في النافبار.
// الاختبار بيعتمد على العقد نفسه (predicate) مش على بيانات أدوار، عشان يبقى ثابت في أي بيئة.
import { describe, expect, it } from 'vitest';
import { MENUS, menusFor, type OdooMenuItem } from '../odoo/menus';
import type { Page } from '../access';

const pages = (menus: OdooMenuItem[]): Page[] => menus.flatMap((m) => [
  ...(m.page ? [m.page] : []),
  ...(m.children ? pages(m.children) : []),
]);
const names = (menus: OdooMenuItem[]): string[] => menus.flatMap((m) => [m.name, ...(m.children ? names(m.children) : [])]);

describe('menusFor', () => {
  it('keeps only allowed pages', () => {
    const kept = menusFor(MENUS, (p) => p !== 'users' && p !== 'settings');
    expect(pages(kept)).not.toContain('users');
    expect(pages(kept)).not.toContain('settings');
    expect(names(kept)).not.toContain('المستخدمين');
    expect(names(kept)).not.toContain('الاستيراد');
    expect(pages(kept).length).toBeGreaterThan(0);
  });

  it('keeps everything when every page is allowed', () => {
    const all = menusFor(MENUS, () => true);
    expect(pages(all).sort()).toEqual(pages(MENUS).sort());
  });

  it('drops menus and groups that end up empty', () => {
    const kept = menusFor(MENUS, () => false);
    expect(kept).toEqual([]);
  });

  it('keeps a top menu when at least one child is allowed', () => {
    const allowed = pages(MENUS)[0];
    const kept = menusFor(MENUS, (p) => p === allowed);
    expect(kept.length).toBeGreaterThan(0);
    for (const menu of kept) {
      const leaves = menu.children ?? (menu.page ? [menu] : []);
      expect(leaves.length).toBeGreaterThan(0);
    }
  });
});

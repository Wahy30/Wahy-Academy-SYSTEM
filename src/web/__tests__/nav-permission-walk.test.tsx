import { describe, it, expect } from 'vitest';
import { canOpenPage, PAGES, type Page } from '../access';
import { SECTIONS, visibleItems, itemPages } from '../shell/sections';
import { resolveSectionTarget } from '../shell/last-page';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Role } from '../../contracts/types';
import type { Me } from '../api';

// قاعدة أحمد (5 ديسمبر 2026): مصدر واحد للتنقّل = مفاتيح المصفوفة.
// أي بند أو زرار بيظهر لازم المفتاح اللي بيشغّله موجود فعلًا في الحارس، ومفيش مفتاح في المصفوفة من غير سطح.
// التست ده بيمشي التنقّل لكل دور على حقيقته: كل بند ظاهر لازم يفتح، وكل كارت قسم لازم يودّي لصفحة مفتوحة.
const ROLES: Role[] = ['owner', 'admin', 'accountant', 'coordinator', 'marketing', 'sales', 'teacher'];
const me = (role: Role): Me => ({ user: { id: 'u1', name: 'موظف', username: 'u', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) });

/** بوابة السيرفر لكل صفحة، مكتوبة من الراوت نفسه (module.ts). الصفحة متبقاش أخف من الراوت. */
const SERVER_GATE: Partial<Record<Page, string[]>> = {
  progressReports: ['progressReports.read'], // GET /progress-reports
  progressReport: ['progressReports.read'], // GET /progress-reports/:id (صفحة الكتابة)
  settings: ['settings.manage'],
  users: ['users.manage'],
  permissions: ['users.manage'],
  systemHealth: ['system.health'],
  imports: ['imports.manage'],
  billing: ['billing.read'],
  billingStatement: ['billing.read'],
  ledgerReports: ['billing.read'],
  aging: ['billing.read'],
};

describe('navigation is driven by the permission matrix only', () => {
  it.each(ROLES)('%s: every visible nav item opens its page', role => {
    const m = me(role);
    for (const section of SECTIONS) {
      for (const item of visibleItems(m, section)) {
        for (const leaf of itemPages(item)) {
          expect({ role, section: section.key, item: leaf.label, opens: canOpenPage(m, leaf.page!) })
            .toEqual({ role, section: section.key, item: leaf.label, opens: true });
        }
      }
    }
  });

  it.each(ROLES)('%s: every section card lands on a page the role may open', role => {
    const m = me(role);
    for (const section of SECTIONS) {
      if (visibleItems(m, section).length === 0) continue; // القسم مش ظاهر أصلًا
      const target = resolveSectionTarget(m, m.user.id, section);
      expect({ role, section: section.key, opens: canOpenPage(m, target.page) })
        .toEqual({ role, section: section.key, opens: true });
    }
  });

  it.each(ROLES)('%s: a page is never open with a key the role lacks', role => {
    const m = me(role);
    for (const [page, keys] of Object.entries(SERVER_GATE) as [Page, string[]][]) {
      if (!keys.every(k => m.permissions.includes(k))) {
        expect({ role, page, opens: canOpenPage(m, page) }).toEqual({ role, page, opens: false });
      }
    }
  });

  it('every page in PAGES is reachable from the menu or is the account/launcher shell', () => {
    const listed = new Set(SECTIONS.flatMap(s => visibleItems(me('owner'), s)).flatMap(itemPages).map(i => i.page));
    // صفحات مش بنود منيو بحكم التصميم: الشل (الأقسام/الرئيسية/حسابي)، «مرتباتي» (للمدرس، بتظهر له في قسم الحسابات)،
    // لوحة القرارات، كشف حساب الأسرة (زر جوه صفحة الأسرة)، وصلاحيات الأدوار (من جوه الإعدادات).
    // صفحة كتابة تقرير التقدم كمان: بتتفتح من صف في القايمة (#/progressReport/<id>) مش بند منيو.
    // ملخص الشهر (٩ ديسمبر ٢٠٢٦) كمان: بيتفتح من زرار جوه صفحة تقارير التقدم، مش بند منيو.
    const allowed = new Set<Page>(['launcher', 'home', 'account', 'payrollOwn', 'decisionMetrics', 'billingStatement', 'permissions', 'progressReport', 'progressMonthly']);
    for (const { key } of PAGES) {
      if (allowed.has(key)) continue;
      expect({ page: key, listed: listed.has(key) }).toEqual({ page: key, listed: true });
    }
  });
});

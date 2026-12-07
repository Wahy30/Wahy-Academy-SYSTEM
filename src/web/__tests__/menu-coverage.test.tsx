// خطوة ٠ من مواصفة المسارات (أحمد 7 ديسمبر): مصدر واحد للمنيو + اختبار شمول.
// صفحة الأقسام والكروت والمنيو كلهم بيتولدوا من SECTIONS؛ أي صفحة جديدة لازم يكون ليها مكان في المنيو
// أو تتسجل صراحة هنا كصفحة مش منيو (بسببها) — وإلا التست بيقع.
import { expect, it } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { ROLES, type Role } from '../../contracts/types';
import type { Me } from '../api';
import { PAGES, type Page } from '../access';
import { launcherSections } from '../App';
import { LAUNCHER_ORDER, SECTIONS, itemPages } from '../shell/sections';

/** صفحات مقصود إنها مش بند منيو، وسبب كل واحدة. */
const NOT_IN_MENU: Partial<Record<Page, string>> = {
  launcher: 'صفحة الأقسام نفسها — زرار ثابت في الشريط',
  home: 'رئيسية قسم الداشبورد (القسم مالوش منيوهات)',
  progressReport: 'سجل مفتوح تحت تقارير التقدم',
  billingStatement: 'سجل مفتوح تحت فواتير الأسر',
  permissions: 'بتتفتح من شاشة المستخدمين/الإعدادات',
};

const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'حساب تجريبي', username: 'fictional', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) } as Me);

it('كل صفحة ليها مكان في المنيو أو مسجلة صراحة كصفحة مش منيو', () => {
  const inMenu = new Set(SECTIONS.flatMap(s => [...s.items.flatMap(itemPages), ...(s.settings ? [s.settings] : [])]).map(i => i.page));
  const missing = PAGES.map(p => p.key).filter(k => !inMenu.has(k) && !NOT_IN_MENU[k]);
  expect(missing).toEqual([]);
  // ومفيش استثناء لصفحة موجودة أصلًا في المنيو (الاستثناء بيتشال مع الإضافة)
  expect(Object.keys(NOT_IN_MENU).filter(k => inMenu.has(k as Page))).toEqual([]);
});

it('كل بند منيو بيشاور على صفحة معروفة، وكل قسم ليه رئيسية معروفة', () => {
  const known = new Set<string>(PAGES.map(p => p.key));
  for (const s of SECTIONS) {
    expect(known.has(s.home), s.key).toBe(true);
    for (const i of [...s.items.flatMap(itemPages), ...(s.settings ? [s.settings] : [])]) expect(known.has(i.page!), s.key + ' · ' + i.label).toBe(true);
  }
});

it('صفحة الأقسام بتعرض الأقسام نفسها بنفس الاسم (مفيش قايمة أقسام تانية)', () => {
  expect([...LAUNCHER_ORDER].sort()).toEqual(SECTIONS.map(s => s.key).sort());
  const owner = launcherSections(me('owner'));
  expect(owner.map(s => s.id)).toEqual(LAUNCHER_ORDER);
  for (const l of owner) expect(l.label).toBe(SECTIONS.find(s => s.key === l.id)!.label);
});

it.each([...ROLES])('أقسام صفحة الأقسام لـ%s جزء من SECTIONS وبنفس الترتيب', (role) => {
  const ids = launcherSections(me(role)).map(s => s.id);
  expect(ids).toEqual(LAUNCHER_ORDER.filter(k => ids.includes(k)));
});

// ---- خطوة ١: جدول المسارات هو المصدر الوحيد ----
import { parseHash, toHash } from '../hash-route';
import { IDENTITY_ROWS, resolveRow, routeOf, routeRow } from '../routes/resolve';
import { ROUTES } from '../routes/table';

it('كل بند منيو جاي من سطر في جدول المسارات، والاسم هو اسم السطر بالحرف', () => {
  for (const s of SECTIONS) for (const i of [...s.items.flatMap(itemPages), ...(s.settings ? [s.settings] : [])]) {
    expect(i.route, s.key + ' · ' + i.label).toBeDefined();
    expect(i.label).toBe(routeRow(i.route!).label);
  }
});

it('هوية كل سطر (path) فريدة، والمفاتيح فريدة', () => {
  const keys = ROUTES.map(r => r.key), paths = IDENTITY_ROWS.map(r => r.path);
  expect(keys.length).toBe(new Set(keys).size);
  expect(paths.filter((p, i) => paths.indexOf(p) !== i)).toEqual([]);
});

it('الرابط المبني من أي سطر بيرجع لنفس السطر (مسار حقيقي بيعيش الريفريش)', () => {
  for (const row of IDENTITY_ROWS) {
    if (row.key === 'launcher') continue;
    // صفحة ليها سطر لتابها الافتراضي: الصفحة نفسها أب (حاوية)، والهوية هي سطر التاب.
    if (row.defaultTab && IDENTITY_ROWS.some(r => r.page === row.page && r.tab === row.defaultTab && !r.record)) { expect(resolveRow({ page: row.page as never, args: {} })?.tab).toBe(row.defaultTab); continue; }
    const back = parseHash(toHash(routeOf(row, { id: 'REC1', draft: 'DRAFT1' })));
    expect(back, row.key).not.toBeNull();
    expect(resolveRow(back!)?.key, row.key).toBe(row.key);
  }
});

it('كل بند منيو مؤقت (alias) بيشاور على هوية موجودة بنفس الصفحة', () => {
  for (const r of ROUTES.filter(r => 'alias' in r && r.alias)) {
    const target = routeRow((r as { alias: string }).alias);
    expect(target.alias, r.key).toBeUndefined();
    expect(target.page, r.key).toBe(r.page);
    expect(target.path, r.key).toBe(r.path);
  }
});

it('الأب (parent) موجود ومفيش دايرة', () => {
  for (const row of IDENTITY_ROWS) {
    const seen = new Set<string>();
    for (let r: typeof row | undefined = row; r; r = r.parent ? routeRow(r.parent) : undefined) { expect(seen.has(r.key), row.key).toBe(false); seen.add(r.key); }
  }
});

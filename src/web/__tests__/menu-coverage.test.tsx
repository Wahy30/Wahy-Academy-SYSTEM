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

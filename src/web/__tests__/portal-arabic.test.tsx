// Parent portal: English LTR by default with an Arabic RTL switch (remembered in localStorage), names and numbers isolated so mixed Arabic/English lines keep their order, readable brand text.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { Portal } from '../PublicPages';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
const view = {
  parent_first_name: 'QA-مريم', timezone: 'Africa/Cairo', children: [{ first_name: 'QA-خديجة' }],
  lessons: [{ starts_at: '2026-12-03T08:00:00.000Z', duration_min: 45, child: 'QA-خديجة', teacher: 'يوسف' }],
  invoices: [{ period_start: '2026-12-03', period_end: '2027-01-03', due_date: '2026-12-10', currency: 'USD', total: 6000, balance: 6000, pay_url: null }],
  reports: [],
};
const mount = async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view), { status: 200 })));
  vi.stubGlobal('location', { ...window.location, pathname: '/portal', search: '', hostname: 'staging.wahyacademy.online' });
  const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
  await act(async () => root.render(<Portal />));
  return { el, root, main: el.querySelector('main')! };
};
const switchBtn = (el: HTMLElement) => Array.from(el.querySelectorAll('button')).find((b) => b.getAttribute('data-lang-switch') !== null)!;
it('is English LTR by default with a visible language switch and no Arabic UI text', async () => {
  const { el, root, main } = await mount();
  expect(main.getAttribute('dir')).toBe('ltr'); expect(main.getAttribute('lang')).toBe('en');
  const text = main.textContent ?? '';
  for (const w of ['Upcoming lessons', 'Invoices', 'Progress reports', 'No reports yet', 'Sign out', 'balance', 'min']) expect(text).toContain(w);
  expect(text).toContain('3 December 2026');
  expect(text).toContain('10 December 2026');
  expect(text).not.toContain('2026-12-03'); // مفيش تاريخ ISO خام
  for (const w of ['الحصص القادمة', 'الفواتير', 'تسجيل الخروج', 'دقيقة']) expect(text).not.toContain(w);
  expect(switchBtn(el).textContent).toBe('العربية');
  await act(async () => root.unmount()); el.remove();
});
it('the switch flips to Arabic RTL, remembers the choice, and flips back', async () => {
  const a = await mount();
  await act(async () => switchBtn(a.el).click());
  expect(a.el.querySelector('main')!.getAttribute('dir')).toBe('rtl');
  expect(localStorage.getItem('wahy_portal_lang')).toBe('ar');
  expect(switchBtn(a.el).textContent).toBe('English');
  // Gemini 123: تواريخ الفواتير في البوابة بنفس الشكل الطويل — عربي مع العربي وإنجليزي مع الإنجليزي
  expect(a.el.textContent).toContain('3 ديسمبر 2026');
  expect(a.el.textContent).toContain('10 ديسمبر 2026');
  await act(async () => a.root.unmount()); a.el.remove();
  const b = await mount(); // a fresh visit remembers Arabic
  expect(b.main.getAttribute('lang')).toBe('ar');
  await act(async () => switchBtn(b.el).click());
  expect(b.el.querySelector('main')!.getAttribute('dir')).toBe('ltr'); expect(localStorage.getItem('wahy_portal_lang')).toBe('en');
  await act(async () => b.root.unmount()); b.el.remove();
});
it('renders Arabic RTL with isolated names and no English UI text', async () => {
  localStorage.setItem('wahy_portal_lang', 'ar');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view), { status: 200 })));
  vi.stubGlobal('location', { ...window.location, pathname: '/portal', search: '', hostname: 'staging.wahyacademy.online' });
  const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
  await act(async () => root.render(<Portal />));
  const main = el.querySelector('main')!;
  expect(main.getAttribute('dir')).toBe('rtl'); expect(main.getAttribute('lang')).toBe('ar');
  const text = main.textContent ?? '';
  for (const w of ['السلام عليكم', 'الحصص القادمة', 'الفواتير', 'تقارير التقدّم', 'لا توجد تقارير بعد', 'تسجيل الخروج', 'المتبقي', 'دقيقة']) expect(text).toContain(w);
  for (const w of ['Upcoming', 'Invoices', 'Progress reports', 'Sign out', 'balance', ' min', 'No reports']) expect(text).not.toContain(w);
  const kids = Array.from(main.querySelectorAll('section')).find((x) => x.querySelector('h2')?.textContent === 'الأبناء');
  expect(kids?.textContent).toContain('QA-خديجة');
  const li = main.querySelectorAll('section ul li')[1]!;
  const isolated = Array.from(li.querySelectorAll('bdi')).map((b) => b.textContent);
  expect(isolated).toEqual(expect.arrayContaining(['QA-خديجة', 'يوسف', '45']));
  await act(async () => root.unmount()); el.remove();
});
it('brand text is not white on the light public page', () => {
  const css = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
  expect(css).toMatch(/\.public-page \.sidebar-brand strong\s*\{\s*color:\s*var\(--brand\)/);
});
it('document html lang/dir follow the portal language and are restored on leaving the portal', async () => {
  document.documentElement.setAttribute('lang', 'en'); document.documentElement.setAttribute('dir', 'ltr');
  const a = await mount();
  expect(document.documentElement.getAttribute('lang')).toBe('en'); expect(document.documentElement.getAttribute('dir')).toBe('ltr');
  await act(async () => switchBtn(a.el).click());
  expect(document.documentElement.getAttribute('lang')).toBe('ar'); expect(document.documentElement.getAttribute('dir')).toBe('rtl');
  await act(async () => a.root.unmount()); a.el.remove();
  expect(document.documentElement.getAttribute('lang')).toBe('en'); expect(document.documentElement.getAttribute('dir')).toBe('ltr');
});
it('Dot 18: the invoice period shows the last service day, same as the invoice image (not the stored end date)', async () => {
  const { el, root, main } = await mount();
  expect(main.textContent).toContain('2 January 2027'); // 3 Jan نهاية مخزنة ← آخر يوم خدمة 2 Jan
  expect(main.textContent).not.toContain('3 January 2027');
  await act(async () => switchBtn(el).click());
  expect(el.textContent).toContain('2 يناير 2027');
  expect(el.textContent).not.toContain('3 يناير 2027');
  await act(async () => root.unmount()); el.remove();
});

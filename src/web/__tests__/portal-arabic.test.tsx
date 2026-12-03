// Parent portal: Arabic RTL by default (English only for English browsers or a stored choice), a visible language switch remembered in localStorage, names and numbers isolated so mixed Arabic/English lines keep their order, readable brand text.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { Portal, Unsubscribe } from '../PublicPages';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
const view = {
  parent_first_name: 'QA-مريم', timezone: 'Africa/Cairo', children: [{ first_name: 'QA-خديجة' }],
  lessons: [{ starts_at: '2026-12-03T08:00:00.000Z', duration_min: 45, child: 'QA-خديجة', teacher: 'يوسف' }],
  invoices: [{ period_start: '2026-12-03', period_end: '2027-01-03', due_date: '2026-12-10', currency: 'USD', total: 6000, balance: 6000, pay_url: null }],
  reports: [],
};
const mount = async (navLang = 'en-US') => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view), { status: 200 })));
  vi.stubGlobal('location', { ...window.location, pathname: '/portal', search: '', hostname: 'staging.wahyacademy.online' });
  vi.stubGlobal('navigator', { ...window.navigator, language: navLang });
  const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
  await act(async () => root.render(<Portal />));
  return { el, root, main: el.querySelector('main')! };
};
const switchBtn = (el: HTMLElement) => Array.from(el.querySelectorAll('button')).find((b) => b.getAttribute('data-lang-switch') !== null)!;
it('an English browser gets English LTR with a visible language switch and no Arabic UI text', async () => {
  const { el, root, main } = await mount('en-US');
  expect(main.getAttribute('dir')).toBe('ltr'); expect(main.getAttribute('lang')).toBe('en');
  const text = main.textContent ?? '';
  for (const w of ['Upcoming lessons', 'Invoices', 'Progress reports', 'No reports yet', 'Sign out', 'remaining', 'Total', 'Paid', 'min']) expect(text).toContain(w);
  expect(text).toContain('3 December 2026');
  expect(text).toContain('10 December 2026');
  expect(text).toContain('Thursday 3 December, 10:00 AM'); // الحصص من غير فواصل زايدة
  expect(text).not.toContain('2026-12-03'); // مفيش تاريخ ISO خام
  for (const w of ['الحصص الجاية', 'الفواتير', 'تسجيل الخروج', 'دقيقة']) expect(text).not.toContain(w);
  expect(switchBtn(el).textContent).toBe('العربية');
  await act(async () => root.unmount()); el.remove();
});
it('defaults to Arabic RTL for any non-English browser, and a stored choice always wins', async () => {
  const a = await mount('ar-EG');
  expect(a.main.getAttribute('dir')).toBe('rtl'); expect(a.main.getAttribute('lang')).toBe('ar');
  expect(a.main.textContent).toContain('السلام عليكم يا');
  expect(switchBtn(a.el).textContent).toBe('English');
  await act(async () => a.root.unmount()); a.el.remove();
  localStorage.clear();
  const fr = await mount('fr-FR'); // أي لغة مش إنجليزي ← عربي
  expect(fr.main.getAttribute('lang')).toBe('ar');
  await act(async () => fr.root.unmount()); fr.el.remove();
  localStorage.setItem('wahy_portal_lang', 'en'); // اختيار محفوظ يكسب على المتصفح العربي
  const b = await mount('ar-EG');
  expect(b.main.getAttribute('lang')).toBe('en');
  await act(async () => b.root.unmount()); b.el.remove();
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
  for (const w of ['السلام عليكم يا', 'الحصص الجاية', 'الفواتير', 'تقارير التقدم', 'لسه مفيش تقارير', 'تسجيل الخروج', 'قيمة الفاتورة', 'المدفوع', 'المتبقي', 'دقيقة']) expect(text).toContain(w);
  for (const w of ['Upcoming', 'Invoices', 'Progress reports', 'Sign out', 'remaining', ' min', 'No reports']) expect(text).not.toContain(w);
  expect(text).toContain('الخميس 3 ديسمبر، 10:00 ص'); // حصة الخميس 10:00 ص بتوقيت القاهرة
  expect(text).not.toContain('الخميس،');
  expect(text).toContain('60.00 USD'); // الفلوس من moneyText: أرقام لاتينية + كود ISO
  expect(text).not.toContain('$');
  const kids = Array.from(main.querySelectorAll('section')).find((x) => x.querySelector('h2')?.textContent === 'الأولاد');
  expect(kids?.textContent).toContain('QA-خديجة');
  const li = main.querySelectorAll('section ul li')[1]!;
  const isolated = Array.from(li.querySelectorAll('bdi')).map((b) => b.textContent);
  expect(isolated).toEqual(expect.arrayContaining(['QA-خديجة', 'يوسف', '45']));
  await act(async () => root.unmount()); el.remove();
});
it('the unsubscribe page is Arabic by default with matching html lang, an English switch, and Arabic bad-link text', async () => {
  document.documentElement.setAttribute('lang', 'ar'); document.documentElement.setAttribute('dir', 'rtl');
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
  vi.stubGlobal('location', { ...window.location, pathname: '/unsubscribe', search: '?t=abc', hostname: 'staging.wahyacademy.online' });
  vi.stubGlobal('navigator', { ...window.navigator, language: 'ar-EG' });
  const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
  await act(async () => root.render(<Unsubscribe />));
  const main = el.querySelector('main')!;
  expect(main.getAttribute('dir')).toBe('rtl'); expect(main.getAttribute('lang')).toBe('ar');
  expect(document.documentElement.getAttribute('lang')).toBe('ar'); // html lang مطابق للنص
  expect(main.textContent).toContain('مش عايز تستلم رسايل متابعة من أكاديمية وحي؟');
  expect(main.textContent).toContain('إلغاء الاشتراك');
  await act(async () => switchBtn(el).click());
  expect(el.querySelector('main')!.getAttribute('lang')).toBe('en');
  expect(document.documentElement.getAttribute('lang')).toBe('en');
  expect(el.textContent).toContain('Stop follow-up emails from Wahy Academy?');
  await act(async () => root.unmount()); el.remove();
  expect(document.documentElement.getAttribute('lang')).toBe('ar'); // رجع زي ما كان بعد المغادرة
  vi.unstubAllGlobals(); localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
  vi.stubGlobal('location', { ...window.location, pathname: '/unsubscribe', search: '', hostname: 'staging.wahyacademy.online' });
  vi.stubGlobal('navigator', { ...window.navigator, language: 'ar-EG' });
  const el2 = document.createElement('div'); document.body.append(el2); const root2 = createRoot(el2);
  await act(async () => root2.render(<Unsubscribe />));
  expect(el2.textContent).toContain('الرابط ده مش شغّال. ردّ على أي إيميل مننا وهنلغي اشتراكك بإيدينا.');
  await act(async () => root2.unmount()); el2.remove();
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

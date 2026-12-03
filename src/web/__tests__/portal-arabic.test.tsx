// Parent portal: English by default unless a stored «العربية» choice (السلوك الأصلي — «عربي دايمًا» اترجع عنه كتغيير سلوك ومعروض كقرار منفصل، رِلي المنسق 2:41:30 م)، a visible language switch remembered in localStorage, names and numbers isolated so mixed Arabic/English lines keep their order, readable brand text.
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
it('an Arabic browser also defaults to English LTR; the switch gives Arabic RTL with no English UI text', async () => {
  const { el, root, main } = await mount('ar-EG');
  expect(main.getAttribute('dir')).toBe('ltr'); expect(main.getAttribute('lang')).toBe('en'); // الافتراضي إنجليزي للكل (مفيش اختيار محفوظ)
  await act(async () => switchBtn(el).click());
  expect(main.getAttribute('dir')).toBe('rtl'); expect(main.getAttribute('lang')).toBe('ar');
  const text = main.textContent ?? '';
  for (const w of ['الحصص الجاية', 'الفواتير', 'تسجيل الخروج', 'دقيقة']) expect(text).toContain(w);
  for (const w of ['Upcoming lessons', 'Invoices', 'Progress reports', 'Sign out']) expect(text).not.toContain(w);
  expect(switchBtn(el).textContent).toBe('English');
  await act(async () => root.unmount()); el.remove();
});
it('the default English view has long English dates and no raw ISO', async () => {
  const { el, root, main } = await mount('en-US');
  const text = main.textContent ?? '';
  for (const w of ['Upcoming lessons', 'Invoices', 'Progress reports', 'No reports yet', 'Sign out', 'remaining', 'Total', 'Settled or credited', 'min']) expect(text).toContain(w);
  expect(text).toContain('3 December 2026');
  expect(text).toContain('10 December 2026');
  expect(text).toContain('Thursday 3 December, 10:00 AM'); // الحصص من غير فواصل زايدة
  expect(text).not.toContain('2026-12-03'); // مفيش تاريخ ISO خام
  expect(switchBtn(el).textContent).toBe('العربية');
  await act(async () => root.unmount()); el.remove();
});
it('defaults to English LTR for any browser, and a stored «العربية» choice always wins', async () => {
  const a = await mount('ar-EG');
  expect(a.main.getAttribute('dir')).toBe('ltr'); expect(a.main.getAttribute('lang')).toBe('en');
  await act(async () => a.root.unmount()); a.el.remove();
  localStorage.clear();
  const fr = await mount('fr-FR'); // أي لغة متصفح ← إنجليزي
  expect(fr.main.getAttribute('lang')).toBe('en');
  await act(async () => fr.root.unmount()); fr.el.remove();
  localStorage.setItem('wahy_portal_lang', 'ar'); // اختيار محفوظ يكسب
  const b = await mount('en-US');
  expect(b.main.getAttribute('lang')).toBe('ar');
  expect(b.main.textContent).toContain('السلام عليكم يا');
  expect(switchBtn(b.el).textContent).toBe('English');
  await act(async () => b.root.unmount()); b.el.remove();
});
it('the switch flips to Arabic RTL, remembers the choice, and flips back', async () => {
  const a = await mount(); // الافتراضي إنجليزي
  expect(a.el.querySelector('main')!.getAttribute('dir')).toBe('ltr');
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
it('a partly settled invoice (family credit / credit note) shows «المسدَّد أو المخصوم» as total minus remaining', async () => {
  const settled = { ...view, invoices: [{ period_start: '2026-12-03', period_end: '2027-01-03', due_date: '2026-12-10', currency: 'USD', total: 6000, balance: 2400, pay_url: null }] };
  localStorage.setItem('wahy_portal_lang', 'ar');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(settled), { status: 200 })));
  vi.stubGlobal('location', { ...window.location, pathname: '/portal', search: '', hostname: 'staging.wahyacademy.online' });
  const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
  await act(async () => root.render(<Portal />));
  const text = el.textContent ?? '';
  expect(text).toContain('المسدَّد أو المخصوم'); expect(text).not.toContain('المدفوع ');
  expect(text).toContain('36.00 USD'); // 60.00 - 24.00: كاش + رصيد + إشعار دائن مع بعض
  expect(text).toContain('24.00 USD');
  await act(async () => root.unmount()); el.remove();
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
  for (const w of ['السلام عليكم يا', 'الحصص الجاية', 'الفواتير', 'تقارير التقدم', 'لسه مفيش تقارير', 'تسجيل الخروج', 'قيمة الفاتورة', 'المسدَّد أو المخصوم', 'المتبقي', 'دقيقة']) expect(text).toContain(w);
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
it('the unsubscribe page is English by default with matching html lang, an Arabic switch, and English bad-link text', async () => {
  document.documentElement.setAttribute('lang', 'ar'); document.documentElement.setAttribute('dir', 'rtl');
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
  vi.stubGlobal('location', { ...window.location, pathname: '/unsubscribe', search: '?t=abc', hostname: 'staging.wahyacademy.online' });
  vi.stubGlobal('navigator', { ...window.navigator, language: 'ar-EG' });
  const el = document.createElement('div'); document.body.append(el); const root = createRoot(el);
  await act(async () => root.render(<Unsubscribe />));
  const main = el.querySelector('main')!;
  expect(main.getAttribute('dir')).toBe('ltr'); expect(main.getAttribute('lang')).toBe('en');
  expect(document.documentElement.getAttribute('lang')).toBe('en'); // html lang مطابق للنص
  expect(main.textContent).toContain('Stop follow-up emails from Wahy Academy?');
  await act(async () => switchBtn(el).click());
  expect(el.querySelector('main')!.getAttribute('lang')).toBe('ar');
  expect(document.documentElement.getAttribute('lang')).toBe('ar');
  expect(el.textContent).toContain('مش عايز تستلم رسايل متابعة من أكاديمية وحي؟');
  expect(el.textContent).toContain('إلغاء الاشتراك');
  await act(async () => root.unmount()); el.remove();
  expect(document.documentElement.getAttribute('lang')).toBe('ar'); // رجع زي ما كان بعد المغادرة
  vi.unstubAllGlobals(); localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
  vi.stubGlobal('location', { ...window.location, pathname: '/unsubscribe', search: '', hostname: 'staging.wahyacademy.online' });
  vi.stubGlobal('navigator', { ...window.navigator, language: 'ar-EG' });
  const el2 = document.createElement('div'); document.body.append(el2); const root2 = createRoot(el2);
  await act(async () => root2.render(<Unsubscribe />));
  expect(el2.textContent).toContain('This link is not valid. Reply to any of our emails and we will remove you by hand.');
  await act(async () => root2.unmount()); el2.remove();
});
it('brand text is not white on the light public page', () => {
  const css = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
  expect(css).toMatch(/\.public-page \.sidebar-brand strong\s*\{\s*color:\s*var\(--brand\)/);
});
it('document html lang/dir follow the portal language and are restored on leaving the portal', async () => {
  document.documentElement.setAttribute('lang', 'en'); document.documentElement.setAttribute('dir', 'ltr');
  const a = await mount();
  expect(document.documentElement.getAttribute('lang')).toBe('en'); expect(document.documentElement.getAttribute('dir')).toBe('ltr'); // الافتراضي إنجليزي
  await act(async () => switchBtn(a.el).click());
  expect(document.documentElement.getAttribute('lang')).toBe('ar'); expect(document.documentElement.getAttribute('dir')).toBe('rtl');
  await act(async () => a.root.unmount()); a.el.remove();
  expect(document.documentElement.getAttribute('lang')).toBe('en'); expect(document.documentElement.getAttribute('dir')).toBe('ltr');
});
it('Dot 18: the invoice period shows the last service day, same as the invoice image (not the stored end date)', async () => {
  localStorage.setItem('wahy_portal_lang', 'ar');
  const { el, root, main } = await mount();
  expect(main.textContent).toContain('2 يناير 2027'); // 3 Jan نهاية مخزنة ← آخر يوم خدمة 2 Jan (هنا باختيار محفوظ عربي)
  expect(main.textContent).not.toContain('3 يناير 2027');
  await act(async () => switchBtn(el).click());
  expect(el.textContent).toContain('2 January 2027');
  expect(el.textContent).not.toContain('3 January 2027');
  await act(async () => root.unmount()); el.remove();
});

// Parent portal: Arabic RTL, names and numbers isolated so mixed Arabic/English lines keep their order, readable brand text.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { Portal } from '../PublicPages';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.unstubAllGlobals());
const view = {
  parent_first_name: 'QA-مريم', timezone: 'Africa/Cairo', children: [{ first_name: 'QA-خديجة' }],
  lessons: [{ starts_at: '2026-12-03T08:00:00.000Z', duration_min: 45, child: 'QA-خديجة', teacher: 'يوسف' }],
  invoices: [{ period_start: '2026-12-03', period_end: '2027-01-03', due_date: '2026-12-10', currency: 'USD', total: 6000, balance: 6000, pay_url: null }],
  reports: [],
};
it('renders Arabic RTL with isolated names and no English UI text', async () => {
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

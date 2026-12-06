// عيب الطباعة 6 ديسمبر: صورة الفاتورة الأطول من A4 كانت بتتقص وبتتكرر. التقسيم بيحافظ على كل بكسل مرة واحدة بس.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { A4_RATIO, INVOICE_IMAGE_WIDTH, planPrintPages, safePx } from '../../modules/billing/ui/invoice/print-pages';
import { InvoicePrintPages } from '../../modules/billing/ui/invoice/InvoicePrintPages';

const W = INVOICE_IMAGE_WIDTH, PAGE = Math.floor(W * A4_RATIO), SAFE = safePx(W), FIRST = PAGE - SAFE, NEXT = PAGE - 2 * SAFE;
const covers = (pages: { top: number; height: number }[], h: number) => {
  let at = 0; pages.forEach((p, i) => { expect(p.top).toBe(at); expect(p.height).toBeGreaterThan(0); expect(p.height).toBeLessThanOrEqual(i ? NEXT : FIRST); at += p.height; });
  expect(at).toBe(h);
};

it('صورة قد الورقة أو أقصر: صفحة واحدة بحجمها الطبيعي', () => {
  expect(planPrintPages(W, 1200, [])).toEqual({ scale: 1, pages: [{ top: 0, height: 1200 }] });
  expect(planPrintPages(W, FIRST, [])).toEqual({ scale: 1, pages: [{ top: 0, height: FIRST }] });
  expect(SAFE).toBe(41);
});

it('الفاتورة العادية (1800px زي فاتورة بندين وشروط) بتتصغر لصفحة واحدة، مش أقل من 80%', () => {
  const p = planPrintPages(W, 1800, [900, 1500]);
  expect(p.pages).toEqual([{ top: 0, height: 1800 }]);
  expect(p.scale).toBeCloseTo(FIRST / 1800, 5);
  expect(p.scale).toBeGreaterThanOrEqual(0.8);
});

it('الفاتورة الطويلة بتكمل على صفحات، والقطع عند أبعد مكان آمن في الصفحة، وكل بكسل مرة واحدة', () => {
  const breaks = [700, 850, 1000, 1150, 1300, 1450, 1600, 1750, 1900, 2050, 2200, 2350, 2500, 2650, 2800, 2950, 3100, 3250, 3400];
  const p = planPrintPages(W, 3500, breaks);
  expect(p.scale).toBe(1);
  covers(p.pages, 3500);
  expect(p.pages.map(x => x.top)).toEqual([0, 1450, 2800]);
});

it('مفيش مكان آمن جوه الصفحة: القطع عند آخر الصفحة بدل ما يقف أو يكرر', () => {
  const p = planPrintPages(W, 4000, [10, 20]);
  covers(p.pages, 4000);
  expect(p.pages[0]).toEqual({ top: 0, height: FIRST });
});

it('أماكن قطع غلط (سالب، بره الصورة، مكرر، NaN) بتتجاهل', () => {
  const p = planPrintPages(W, 3000, [-5, NaN, 1400, 1400, 5000, 0]);
  covers(p.pages, 3000);
  expect(p.pages[0]!.height).toBe(1400);
});

it('منطقة الطباعة: صفحة لكل جزء، بنفس الصورة، والجزء التاني بيبدأ من مكان القطع', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  await act(async () => root.render(<InvoicePrintPages url="blob:x" layout={{ height: 3000, breaks: [1400] }} />));
  const pages = host.querySelectorAll('.invoice-print-page');
  expect(pages).toHaveLength(3);
  expect([...host.querySelectorAll('img')].every(i => i.getAttribute('src') === 'blob:x')).toBe(true);
  const imgs = host.querySelectorAll<HTMLImageElement>('img');
  expect(imgs[0]!.style.marginTop).toBe('');
  expect(imgs[1]!.style.marginTop).toBe('-' + Math.round(1400 * 210 / W * 1000) / 1000 + 'mm');
  await act(async () => root.render(<InvoicePrintPages url="blob:x" layout={{ height: 0, breaks: [] }} />));
  expect(host.querySelectorAll('.invoice-print-page')).toHaveLength(1);
  act(() => root.unmount()); host.remove(); vi.unstubAllGlobals();
});

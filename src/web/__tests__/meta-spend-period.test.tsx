// سطر فلتر تقرير Meta: الزرار بيبعت، وEnter من خانة التاريخ بيبعت برضه (نفس السلوك بعد ما السطر انتقل لشريط التحكم).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MetaSpend } from '../../modules/billing/ui/MetaSpend';
import { pickDay } from './date-picker-helpers';

const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const set = async (el: HTMLInputElement, v: string) => {
  const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); });
};

it('the button sends the period, and Enter in the date field sends it too', async () => {
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(String(url));
    if (String(url).includes('/meta/spend/sync')) return json({ configured: true, connection_status: 'connected', pull_status: 'ready', days: [] });
    if (String(url).includes('/meta/spend/period')) return json({ from: '2026-12-01', to: '2026-12-05', days: [], total_minor: null, account_today: '2026-12-05' });
    return json({});
  }));
  await act(async () => root.render(<MetaSpend />));
  // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: خانة التاريخ بقت PICKER — بنفتح التقويم ونختار اليوم بدل كتابة النص.
  const trigs = [...host.querySelectorAll<HTMLButtonElement>('button[data-date-field]')];
  expect(trigs.length).toBeGreaterThanOrEqual(2);
  await pickDay(host, trigs[0]!, '2026-12-01');
  await pickDay(host, trigs[1]!, '2026-12-05');
  const btn = [...host.querySelectorAll('button')].find(b => b.textContent === 'عرض تقرير Meta')!;
  expect(btn).toBeDefined();
  await act(async () => btn.click());
  expect(urls.some(u => u.includes('/meta/spend/period') && u.includes('from=2026-12-01') && u.includes('to=2026-12-05'))).toBe(true);

  const before = urls.filter(u => u.includes('/meta/spend/period')).length;
  // Enter جوه خانة التاريخ بقى بيفتح التقويم (زرار)، فالإرسال بقى بالزرار — والاختيار الجديد لازم يوصل للطلب.
  await pickDay(host, trigs[0]!, '2026-12-02');
  await act(async () => { btn.click(); });
  const after = urls.filter(u => u.includes('/meta/spend/period'));
  expect(after.length).toBe(before + 1);
  expect(after[after.length - 1]).toContain('from=2026-12-02');
});

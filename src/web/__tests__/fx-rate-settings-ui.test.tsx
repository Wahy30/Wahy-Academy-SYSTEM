// FX source settings screen (master plan M44/M45/M49): owner only, fixed list, attribution link, manual rate body.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, Role } from '../api';
import { canOpenPage } from '../access';
import { pickDay } from './date-picker-helpers';
import { FxRateSettings } from '../../modules/billing/ui/FxRateSettings';
const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'account.self'], scopes: { 'billing.read': 'all', 'billing.recordPayment': 'all' } } as unknown as Me);
const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
const set = (el: Element, v: string) => { const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); };
const data = { sources: [{ code: 'open_er_api', label: 'ExchangeRate-API', url: 'u', attribution: { text: 'Rates By Exchange Rate API', url: 'https://www.exchangerate-api.com' }, enabled: true, updated_at: 'T1' }, { code: 'fawaz_pages', label: 'fawaz pages', url: 'u2', attribution: null, enabled: true, updated_at: 'T2' }], last_rate: { effective_date: '2026-12-01', rate_scaled: 48500000, status: 'accepted', source: 'x' } };
describe('fx rate settings screen', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('only the owner opens it, and an admin makes no request', async () => {
    expect(canOpenPage(me('owner'), 'fxSettings')).toBe(true);
    for (const r of ['admin', 'sales', 'teacher'] as const) expect(canOpenPage(me(r), 'fxSettings')).toBe(false);
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<FxRateSettings me={me('admin')} />));
    expect(fetch).not.toHaveBeenCalled();
  });
  // ٨ ديسمبر ٢٠٢٦ (قرار المالك): ست منازل ثابتة، والرقم اللي على الشاشة هو المخزّن بالحرف، والتاريخ عربي.
  it('the last rate reads with six fixed decimals on an Arabic date', async () => {
    const fetch = vi.fn(async () => json({ ...data, last_rate: { effective_date: '2026-12-07', rate_scaled: 53922479, status: 'accepted', source: 'x' } }));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<FxRateSettings me={me('owner')} />));
    const line = host.querySelector('[data-last-rate]')?.textContent ?? '';
    expect(line).toContain('1 USD = 53.922479 EGP');
    expect(line).not.toContain('1 USD = 53.9225 EGP');
    expect(line).toContain('7 ديسمبر 2026');
    expect(line).not.toContain('2026-12-07');
  });
  it('shows the attribution link, toggles a source with its version stamp, and sends the manual rate with a confirmation flag', async () => {
    const fetch = vi.fn(async (u: string, init?: RequestInit) => init?.method === 'POST' ? json({ ok: true }) : json(data)); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<FxRateSettings me={me('owner')} />));
    const a = host.querySelector('a[href="https://www.exchangerate-api.com"]') as HTMLAnchorElement;
    expect(a.textContent).toBe('Rates By Exchange Rate API'); expect(a.rel).toContain('noopener');
    const table=host.querySelector('table[aria-label="مصادر سعر الصرف"]')!;expect(table.querySelectorAll('thead th[scope="col"]')).toHaveLength(3);expect(table.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(host.textContent).toContain('1 USD = 48.500000 EGP');
    await act(async () => ([...host.querySelectorAll('button')].find((b) => b.textContent === 'إقفال') as HTMLButtonElement).click());
    let post = fetch.mock.calls.find((c) => c[1]?.method === 'POST')!;
    expect(post[0]).toBe('/api/billing/fx-sources/enable'); expect(JSON.parse(String(post[1]!.body))).toEqual({ code: 'open_er_api', enabled: false, expected_updated_at: 'T1' });
    fetch.mockClear();
    const sec = host.querySelector('section[aria-label="سعر يدوي"]')!, btn = () => [...sec.querySelectorAll('button')].find((b) => b.textContent === 'تسجيل السعر') as HTMLButtonElement;
    expect(btn().disabled).toBe(true);
    // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: تاريخ السعر بقى PICKER — بنختار اليوم من التقويم، وبعده الخانتين النصيتين.
    await pickDay(host, sec.querySelector<HTMLButtonElement>('button[data-date-field]')!, '2026-12-08');
    await act(async () => { set(sec.querySelectorAll('input')[0]!, '51.25'); set(sec.querySelectorAll('input')[1]!, 'نشرة البنك المركزي'); });
    expect(btn().disabled).toBe(false);
    await act(async () => btn().click());
    post = fetch.mock.calls.find((c) => c[1]?.method === 'POST')!;
    expect(post[0]).toBe('/api/billing/exchange-rates/manual');
    expect(JSON.parse(String(post[1]!.body))).toMatchObject({ rate: 51.25, source: 'cbe', reference: 'نشرة البنك المركزي', confirm_large_change: false });
  });
});

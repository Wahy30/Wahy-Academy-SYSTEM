// Owner-only ledger source switches in finance settings: hidden for admin, two-step confirm, sends the version stamp.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, Role } from '../api';
import { FinanceSettings, LedgerSources } from '../../modules/billing/ui/FinanceSettings';
const me = (role: Role, withPay = true): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: ['settings.manage', ...(withPay ? ['billing.recordPayment'] : []), 'account.self'] });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const sources = { sources: [{ code: 'expense', active: false, updated_at: '2026-01-01T00:00:00.000Z' }, { code: 'invoice', active: false, updated_at: '2026-01-01T00:00:00.000Z' }] };
describe('ledger source switches', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const fetchFor = () => vi.fn(async (u: string, init?: RequestInit) => init?.method === 'POST' ? json({ source_type_id: 'fs_invoice' }) : String(u).includes('/billing/ledger/sources') ? json(sources) : json({ settings: [] }));
  // ٩ ديسمبر ٢٠٢٦: القرار اتغيّر — الفراغ بقى عنوان + سطر يشرح لمين القسم. البيانات لسه مش بتتقرا.
  it('a role without billing.recordPayment sees the title and the reason, and never loads them', async () => {
    const fetch = fetchFor(); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<FinanceSettings me={me('admin', false)} />));
    expect(host.textContent).toContain('مصادر دفتر الحسابات');
    expect(host.textContent).toContain('القسم ده للمالك والمحاسب بس.');
    expect(fetch.mock.calls.some(([u]) => String(u).includes('/billing/ledger/sources'))).toBe(false);
  });
  // القسم نفسه (مش الصفحة): صفحة إعدادات الحسابات نفسها لسه بوابتها مالك/إدارة بـ settings.manage (FinanceSettings.tsx:13).
  it('accountant sees the list read-only: switches disabled with the reason, no write call', async () => {
    const fetch = fetchFor(); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerSources me={me('accountant')} />));
    const panel = host.querySelector('[aria-label="مصادر دفتر الحسابات"]')!;
    expect(panel.textContent).toContain('إصدار الفواتير');
    const btns = Array.from(panel.querySelectorAll('li button')) as HTMLButtonElement[];
    expect(btns.length).toBe(2); expect(btns.every((b) => b.disabled)).toBe(true);
    expect(panel.textContent).toContain('للمالك بس.');
    await act(async () => btns[0].click());
    expect(fetch.mock.calls.some(([, i]) => i?.method === 'POST')).toBe(false);
  });
  it('owner turns invoice on only after confirming, with the current stamp', async () => {
    const fetch = fetchFor(); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<FinanceSettings me={me('owner')} />));
    const panel = host.querySelector('[aria-label="مصادر دفتر الحسابات"]')!;
    expect(panel.textContent).toContain('إصدار الفواتير');
    const item = Array.from(panel.querySelectorAll('li')).find((li) => li.textContent!.includes('إصدار الفواتير'))!;
    await act(async () => item.querySelector('button')!.click());
    expect(fetch.mock.calls.some(([, i]) => i?.method === 'POST')).toBe(false);
    const confirm = Array.from(item.querySelectorAll('button')).find((b) => b.textContent === 'أيوه، شغّله')!;
    await act(async () => confirm.click());
    const post = fetch.mock.calls.find(([, i]) => i?.method === 'POST')!;
    expect(post[0]).toBe('/api/billing/ledger/sources/invoice');
    expect(JSON.parse(String(post[1]!.body))).toEqual({ active: true, expected_updated_at: '2026-01-01T00:00:00.000Z' });
  });
});

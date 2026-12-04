import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canOpenPage } from '../access';
import type { Me, Role } from '../api';
import { FinanceSettings } from '../../modules/billing/ui/FinanceSettings';
const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: ['settings.manage', 'account.self'] });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const data = { settings: [
  { key: 'finance.sibling_discount_mode', group: 'finance', min: 0, max: 2, default: 0, value: 0, customized: false },
  { key: 'finance.sibling_discount_bps', group: 'finance', min: 0, max: 10000, default: 0, value: 0, customized: false },
] };
describe('finance settings screen', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const set = (el: HTMLInputElement | HTMLSelectElement, v: string) => { const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); };
  it('only owner and admin can open it', () => {
    for (const r of ['owner', 'admin'] as const) expect(canOpenPage(me(r), 'financeSettings')).toBe(true);
    for (const r of ['sales', 'marketing', 'coordinator', 'teacher'] as const) expect(canOpenPage(me(r), 'financeSettings')).toBe(false);
  });
  it('saves a percent in basis points with the shown value and a reason', async () => {
    const fetch = vi.fn(async (_u: string, init?: RequestInit) => init?.method === 'PATCH' ? json({ key: 'x', value: 1000, changed_at: 'now' }) : json(data));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<FinanceSettings me={me('admin')} />));
    const form = Array.from(host.querySelectorAll('form'))[1]!;
    const [val, reason] = Array.from(form.querySelectorAll('input'));
    const save = form.querySelector('button')!;
    await act(async () => set(val!, '10'));
    await act(async () => set(reason!, 'نسبة خصم الأخوات'));
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    const call = fetch.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(call[0]).toBe('/api/settings/config/finance.sibling_discount_bps');
    expect(JSON.parse(String(call[1]!.body))).toEqual({ value: 1000, expected_value: 0, reason: 'نسبة خصم الأخوات' });
  });
  it('QA-I21: saving without a reason sends nothing and says why; an unchanged value says so', async () => {
    const fetch = vi.fn(async (_u: string, _init?: RequestInit) => json(data)); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<FinanceSettings me={me('admin')} />));
    const form = Array.from(host.querySelectorAll('form'))[1]!;
    const [val, reason] = Array.from(form.querySelectorAll('input')), save = form.querySelector('button')!;
    const patches = () => fetch.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === 'PATCH').length;
    await act(async () => set(val!, '10'));
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    expect(patches()).toBe(0); expect(form.querySelector('[role="alert"]')!.textContent).toBe('اكتب سبب التغيير قبل الحفظ.');
    await act(async () => set(val!, '0'));
    await act(async () => set(reason!, 'سبب'));
    await act(async () => save.click());
    expect(patches()).toBe(0); expect(form.querySelector('[role="alert"]')!.textContent).toBe('القيمة زي الحالية، مفيش حاجة تتغير.');
  });
});

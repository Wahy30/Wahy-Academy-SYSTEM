// M7: the record-payment form lets an owner or admin pick the receiving cash-type account.
/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentForm } from '../../modules/billing/ui/PaymentForm';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const me = { user: { id: 'fictional-admin', name: 'ادمن تجريبي', username: 'fake', role: 'admin', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment'] } as never;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; vi.unstubAllGlobals(); });
describe('payment form account choice', () => {
  it('lists the cash-type accounts for a recorder and keeps the default option first', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { calls.push(String(url)); return new Response(JSON.stringify(String(url).includes('cash-accounts') ? { accounts: [{ account_id: 'la_bank', code: 'bank', label: 'Bank' }] } : { families: [], rows: [], next_cursor: null }), { headers: { 'content-type': 'application/json' } }); }));
    const el = document.createElement('div'); document.body.append(el); root = createRoot(el);
    await act(async () => root!.render(<PaymentForm me={me} mode="record" />));
    await act(async () => { await Promise.resolve(); });
    expect(calls.some((u) => u.endsWith('/api/billing/ledger/cash-accounts'))).toBe(true);
    const options = [...el.querySelectorAll('select')].map((s) => [...s.options].map((o) => o.text)).find((o) => o.includes('Bank'));
    expect(options).toEqual(['الافتراضي (كاش)', 'Bank']);
  });
});

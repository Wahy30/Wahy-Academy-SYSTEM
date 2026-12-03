// Account catalog screen (master plan M6): owner only, add with a valid code, switch off with the version stamp.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, Role } from '../api';
import { canOpenPage } from '../access';
import { LedgerAccounts, validCode } from '../../modules/billing/ui/LedgerAccounts';
const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'account.self'] });
const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
const acct = { account_id: 'a1', code: 'cash', label: 'كاش', account_type: 'asset', active: true, updated_at: '2026-12-01T10:00:00.000Z' };
describe('ledger accounts screen', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it('codes are lowercase letters, digits and underscore only; only the owner opens the page', () => {
    expect(validCode('vodafone_cash')).toBe(true); for (const v of ['', 'Cash', 'a b', 'x-y', 'ا']) expect(validCode(v)).toBe(false);
    expect(canOpenPage(me('owner'), 'ledgerAccounts')).toBe(true);
    for (const r of ['admin', 'sales', 'teacher', 'coordinator'] as const) expect(canOpenPage(me(r), 'ledgerAccounts')).toBe(false);
  });
  it('shows nothing to an admin and lets the owner switch an account off using its version stamp', async () => {
    const fetch = vi.fn(async (_u: string, init?: RequestInit) => init?.method === 'POST' ? json({ account_id: 'a1' }) : json({ accounts: [acct] })); vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<LedgerAccounts me={me('admin')} />));
    expect(host.querySelector('table')).toBeNull(); expect(fetch).not.toHaveBeenCalled();
    act(() => root.unmount()); root = createRoot(host);
    await act(async () => root.render(<LedgerAccounts me={me('owner')} />));
    expect(host.textContent).toContain('كاش');
    const btn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'تعطيل') as HTMLButtonElement;
    await act(async () => btn.click());
    const post = fetch.mock.calls.find((c) => c[1]?.method === 'POST')!;
    expect(post[0]).toBe('/api/billing/ledger/accounts/a1'); expect(JSON.parse(String(post[1]!.body))).toEqual({ label: 'كاش', active: false, expected_updated_at: acct.updated_at });
  });
});

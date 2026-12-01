// Master plan M6: financial account catalog over HTTP. Fictional data, local D1 only.
import { beforeAll, describe, expect, it } from 'vitest';
import { req, resetFamilies } from './support/families-harness';
beforeAll(async () => { await resetFamilies(); });

const make = (code: string, label = 'حساب تجريبي', account_type = 'asset') => ({ code, label, account_type, active: true });
describe('ledger account catalog routes', () => {
  it.each(['admin', 'sales', 'teacher'] as const)('%s cannot read or write the catalog', async (role) => {
    expect((await req('GET', '/billing/ledger/accounts', role)).status).toBe(403);
    expect((await req('POST', '/billing/ledger/accounts', role, make('wallet_x'))).status).toBe(403);
  });
  it('owner lists the seeded accounts, adds a wallet, edits its label, switches it off, and bad input is refused', async () => {
    const list = await req('GET', '/billing/ledger/accounts', 'owner');
    expect(list.status).toBe(200);
    const codes = list.json.accounts.map((a: { code: string }) => a.code);
    expect(codes).toEqual(expect.arrayContaining(['cash', 'bank', 'gateway']));
    expect(codes).not.toContain('wallet_x');
    const created = await req('POST', '/billing/ledger/accounts', 'owner', make('wallet_x', 'محفظة فودافون'));
    expect(created.status).toBe(200);
    const id = created.json.account_id as string;
    const row = (await req('GET', '/billing/ledger/accounts', 'owner')).json.accounts.find((a: { code: string }) => a.code === 'wallet_x');
    expect(row).toMatchObject({ account_id: id, label: 'محفظة فودافون', account_type: 'asset', active: true });
    expect((await req('POST', '/billing/ledger/accounts', 'owner', make('wallet_x'))).status).toBe(409);
    expect((await req('POST', '/billing/ledger/accounts', 'owner', { ...make('bad_type'), account_type: 'nonsense' })).status).toBe(400);
    expect((await req('POST', '/billing/ledger/accounts', 'owner', { ...make('extra_field'), extra: 1 })).status).toBe(400);
    const upd = (b: Record<string, unknown>) => req('POST', `/billing/ledger/accounts/${id}`, 'owner', b);
    expect((await upd({ label: 'محفظة فودافون كاش', active: false, expected_updated_at: 'stale' })).status).toBe(409);
    expect((await upd({ label: 'محفظة فودافون كاش', active: false, expected_updated_at: row.updated_at })).status).toBe(200);
    const after = (await req('GET', '/billing/ledger/accounts', 'owner')).json.accounts.find((a: { code: string }) => a.code === 'wallet_x');
    expect(after).toMatchObject({ label: 'محفظة فودافون كاش', active: false });
    expect((await upd({ label: 'x', active: false, expected_updated_at: row.updated_at })).status).toBe(409);
  });
});

// DECISIONS Q38/Q39 (Ahmed, 29 Nov 2026): discount caps and the sibling discount are set from settings by the administration.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONFIG_REGISTRY } from '../src/config/registry';
import { siblingLineDiscounts, siblingPolicyFrom, type SiblingPolicy } from '../src/shared/sibling-discount';
import { resetFamilies } from './support/families-harness';
import { http, ok } from './support/finance-routes';

const names = ['settings_history_no_update', 'settings_history_no_delete', 'settings_history_no_replace'];
async function cleanup() {
  const t = (await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name='settings_history_no_delete'").first<{ name: string; sql: string }>())!;
  await env.DB.batch([env.DB.prepare('DROP TRIGGER ' + t.name), env.DB.prepare('DELETE FROM settings_change_history'), env.DB.prepare(t.sql),
    env.DB.prepare('DELETE FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(CONFIG_REGISTRY.map((d) => d.key)))]);
}
beforeEach(async () => { await cleanup(); await resetFamilies(); });
afterEach(cleanup);

const KEYS = ['finance.invoice_discount_cap_bps', 'finance.invoice_discount_owner_cap_bps', 'finance.sibling_discount_mode', 'finance.sibling_discount_bps', 'finance.sibling_discount_fixed_usd', 'finance.sibling_discount_fixed_egp', 'finance.sibling_discount_scope'];
const set = (role: string, key: string, body: Record<string, unknown>) => http('PATCH', '/settings/config/' + key, { role: role as never, body });

describe('config API', () => {
  it('lists the finance keys for owner and admin only', async () => {
    const j = await ok<{ settings: { key: string; value: number; customized: boolean }[] }>(http('GET', '/settings/config?group=finance', { role: 'admin' }));
    for (const k of KEYS) expect(j.settings.find((s) => s.key === k)).toMatchObject({ customized: false });
    for (const r of ['sales', 'marketing', 'coordinator', 'teacher']) expect((await http('GET', '/settings/config?group=finance', { role: r as never })).status).toBe(403);
    expect((await http('GET', '/settings/config?group=nope', { role: 'owner' })).status).toBe(400);
  });
  it('changes a value with a reason, writes history, and rejects stale or invalid writes', async () => {
    const r = await ok(set('admin', 'finance.sibling_discount_mode', { value: 1, expected_value: 0, reason: 'Enable percent sibling discount' }));
    expect(r).toMatchObject({ key: 'finance.sibling_discount_mode', value: 1 });
    const h = await env.DB.prepare('SELECT setting_key,new_value_json,reason FROM settings_change_history').all();
    expect(h.results).toEqual([{ setting_key: 'finance.sibling_discount_mode', new_value_json: '1', reason: 'Enable percent sibling discount' }]);
    expect((await set('admin', 'finance.sibling_discount_mode', { value: 2, expected_value: 0, reason: 'Stale screen value' })).status).toBe(409);
    expect((await set('admin', 'finance.sibling_discount_mode', { value: 9, expected_value: 1, reason: 'Out of range value' })).status).toBe(400);
    expect((await set('admin', 'finance.sibling_discount_mode', { value: 2, expected_value: 1 })).status).toBe(400);
    expect((await set('sales', 'finance.sibling_discount_mode', { value: 2, expected_value: 1, reason: 'Sales cannot do this' })).status).toBe(403);
    expect((await set('owner', 'finance.unknown_key', { value: 1, expected_value: 0, reason: 'Unknown key test' })).status).toBe(404);
  });
  it('rejects an owner discount cap below the admin cap, and an admin cap above the owner cap (QA-I22)', async () => {
    const A = 'finance.invoice_discount_cap_bps', O = 'finance.invoice_discount_owner_cap_bps';
    expect((await set('owner', O, { value: 1500, expected_value: 10000, reason: 'Lower owner cap' })).status).toBe(400);
    expect((await set('admin', A, { value: 10001, expected_value: 2000, reason: 'Too high' })).status).toBe(400);
    await ok(set('owner', O, { value: 3000, expected_value: 10000, reason: 'Owner cap 30 percent' }));
    expect((await set('admin', A, { value: 3500, expected_value: 2000, reason: 'Admin above owner' })).status).toBe(400);
    expect((await set('owner', O, { value: 1000, expected_value: 3000, reason: 'Owner below admin' })).status).toBe(400);
    await ok(set('admin', A, { value: 3000, expected_value: 2000, reason: 'Equal caps are fine' }));
  });
  it('Claude Q7: owner cap cannot be saved below the admin cap, whichever setting changes', async () => {
    const msg = 'حد المالك أصغر من حد الإدارة. خلّي حد المالك أكبر من حد الإدارة أو يساويه.';
    const a = await set('owner', 'finance.invoice_discount_owner_cap_bps', { value: 1500, expected_value: 10000, reason: 'Owner cap below admin cap' });
    expect(a.status).toBe(400);expect(JSON.stringify(await a.json())).toContain(msg);
    await ok(set('owner', 'finance.invoice_discount_owner_cap_bps', { value: 3000, expected_value: 10000, reason: 'Lower owner cap' }));
    const b = await set('owner', 'finance.invoice_discount_cap_bps', { value: 3500, expected_value: 2000, reason: 'Admin cap above owner cap' });
    expect(b.status).toBe(400);expect(JSON.stringify(await b.json())).toContain(msg);
    await ok(set('owner', 'finance.invoice_discount_cap_bps', { value: 3000, expected_value: 2000, reason: 'Equal caps are allowed' }));
  });
  it('Codex P2 (#29): concurrent cap updates cannot leave owner cap below admin cap', async () => {
    // Two updates that each pass against the OLD counterpart: admin 2000->8000 while owner 10000->3000.
    const [r1, r2] = await Promise.all([
      set('owner', 'finance.invoice_discount_cap_bps', { value: 8000, expected_value: 2000, reason: 'Raise admin cap' }),
      set('owner', 'finance.invoice_discount_owner_cap_bps', { value: 3000, expected_value: 10000, reason: 'Lower owner cap' }),
    ]);
    expect([r1.status, r2.status].filter((x) => x === 200).length).toBe(1);
    const j = await ok<{ settings: { key: string; value: number }[] }>(http('GET', '/settings/config?group=finance', { role: 'owner' }));
    const admin = j.settings.find((x) => x.key === 'finance.invoice_discount_cap_bps')!.value;
    const owner = j.settings.find((x) => x.key === 'finance.invoice_discount_owner_cap_bps')!.value;
    expect(owner).toBeGreaterThanOrEqual(admin);
  });
  it('QA-I30: only the owner may change the owner discount cap; an admin gets 403 and nothing is written', async () => {
    const r = await set('admin', 'finance.invoice_discount_owner_cap_bps', { value: 5000, expected_value: 10000, reason: 'Admin must not change the owner cap' });
    expect(r.status).toBe(403);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM settings_change_history WHERE setting_key='finance.invoice_discount_owner_cap_bps'").first<{ n: number }>())!.n).toBe(0);
    await ok(set('owner', 'finance.invoice_discount_owner_cap_bps', { value: 5000, expected_value: 10000, reason: 'Owner may change it' }));
    expect((await set('admin', 'finance.invoice_discount_cap_bps', { value: 1500, expected_value: 2000, reason: 'Admin cap stays admin-editable' })).status).toBe(200);
  });
  it('accepts every new key in the history table allowlist', async () => {
    for (const k of KEYS) {
      const d = CONFIG_REGISTRY.find((x) => x.key === k)!;
      // KEYS هنا مفاتيح int بس (مفاتيح الخصم)؛ المفاتيح bool ليها اختبارها لوحدها.
      if (d.type !== 'int') throw new Error('int key expected: ' + k);
      const v = d.min === d.default ? d.min + 1 : d.min;
      expect((await set('owner', k, { value: v, expected_value: d.default, reason: 'Allowlist check ' + k })).status).toBe(200);
    }
  });
  it('the invoice policy carries the sibling rule and the configured caps', async () => {
    await ok(set('admin', 'finance.sibling_discount_mode', { value: 2, expected_value: 0, reason: 'Fixed sibling discount' }));
    await ok(set('admin', 'finance.sibling_discount_fixed_usd', { value: 500, expected_value: 0, reason: 'Five dollars off' }));
    await ok(set('admin', 'finance.invoice_discount_cap_bps', { value: 1500, expected_value: 2000, reason: 'Lower staff cap' }));
    const p = await ok(http('GET', '/billing/invoice-discount-policy', { role: 'admin' }));
    expect(p).toMatchObject({ cap_bps: 1500, standard_cap_bps: 1500, sibling: { mode: 'fixed', fixed: { USD: 500, EGP: 0 }, scope: 'additional' } });
  });
});

describe('siblingLineDiscounts', () => {
  const pct: SiblingPolicy = siblingPolicyFrom({ mode: 1, bps: 1000, usd: 0, egp: 0, scope: 1 });
  const lines = [{ subscription_id: 'b', amount: 8000 }, { subscription_id: 'a', amount: 10000 }, { subscription_id: 'c', amount: 8000 }];
  it('is off with one active subscription or mode off', () => {
    expect(siblingLineDiscounts(pct, 'USD', 1, lines).size).toBe(0);
    expect(siblingLineDiscounts({ ...pct, mode: 'off' }, 'USD', 3, lines).size).toBe(0);
  });
  it('additional: the highest line pays full, others get the percent rounded half up', () => {
    expect([...siblingLineDiscounts(pct, 'USD', 3, lines)]).toEqual([['b', 800], ['c', 800]]);
    expect([...siblingLineDiscounts({ ...pct, bps: 1250 }, 'USD', 2, [{ subscription_id: 'x', amount: 9999 }, { subscription_id: 'y', amount: 4 }])]).toEqual([['y', 1]]);
  });
  it('all: every line; fixed never exceeds the line', () => {
    const fixed = siblingPolicyFrom({ mode: 2, bps: 0, usd: 9000, egp: 0, scope: 2 });
    expect([...siblingLineDiscounts(fixed, 'USD', 3, lines)]).toEqual([['a', 9000], ['b', 8000], ['c', 8000]]);
    expect(siblingLineDiscounts(fixed, 'EGP', 3, lines).size).toBe(0);
  });
});

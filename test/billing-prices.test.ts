// Packages and prices screen (Ahmed, 29 Nov 2026). Fictional data only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDays, cairoToday } from '../src/shared/time';
import { ulid } from '../src/shared/ulid';
import { http, ok, run } from './support/finance-routes';
import { resetFamilies } from './support/families-harness';

const package_id = 'pkg_m45_w3', currency = 'USD' as const;
const future = () => addDays(cairoToday(new Date()), 400);
const cleanup = async () => {
  const guard = 'billing_price_confirmed_no_delete', def = await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(guard).first<{ sql: string }>();
  await env.DB.batch([env.DB.prepare('DROP TRIGGER ' + guard), env.DB.prepare("DELETE FROM price_list WHERE created_by IN ('u_owner','u_admin') OR id LIKE 'pl_test_%'"), env.DB.prepare(def!.sql), env.DB.prepare('UPDATE packages SET active=1 WHERE id=?1').bind(package_id)]);
};
beforeEach(resetFamilies);
afterEach(cleanup);
const audits = async (entity: string, id: string) => (await env.DB.prepare('SELECT action FROM audit_log WHERE entity=?1 AND entity_id=?2 ORDER BY rowid').bind(entity, id).all<{ action: string }>()).results.map((r) => r.action);

describe('packages and prices screen', () => {
  it('owner/admin list prices with packages; other roles are refused', async () => {
    const list = await ok<{ today: string; packages: { id: string; updated_at: string | null }[]; rows: unknown[] }>(http('GET', '/billing/prices', { role: 'admin' }));
    expect(list.today).toBe(cairoToday(new Date()));
    expect(list.packages.find((p) => p.id === package_id)?.updated_at).toEqual(expect.any(String));
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) expect((await http('GET', '/billing/prices', { role })).status).toBe(403);
  });

  it('creates a new price version for today or later, rejects past dates, duplicates and bad amounts', async () => {
    const day = future(), body = { package_id, currency, amount: 12_345, effective_from: day };
    const r = await http('POST', '/billing/prices', { role: 'admin', body });
    expect(r.status).toBe(201);
    const created = await r.json<{ id: string; confirmed: boolean }>();
    expect(created).toMatchObject({ ...body, confirmed: false });
    expect(await audits('price_list', created.id)).toContain('create');
    expect((await http('POST', '/billing/prices', { role: 'owner', body })).status).toBe(409);
    expect((await http('POST', '/billing/prices', { role: 'admin', body: { ...body, effective_from: addDays(cairoToday(new Date()), -1) } })).status).toBe(400);
    for (const amount of [0, -5, 1.5, 100_000_001]) expect((await http('POST', '/billing/prices', { role: 'admin', body: { ...body, amount, effective_from: addDays(day, 1) } })).status).toBe(400);
    expect((await http('POST', '/billing/prices', { role: 'admin', body: { ...body, effective_from: addDays(day, 2), extra: 1 } })).status).toBe(400);
    expect((await http('POST', '/billing/prices', { role: 'sales', body: { ...body, effective_from: addDays(day, 3) } })).status).toBe(403);
    const list = await ok<{ rows: { id: string; state: string; confirmed: boolean }[] }>(http('GET', '/billing/prices', { role: 'owner' }));
    expect(list.rows.find((x) => x.id === created.id)).toMatchObject({ state: 'scheduled', confirmed: false });
  });

  it('withdraws only unconfirmed, unused prices with the current version', async () => {
    const r = await http('POST', '/billing/prices', { role: 'admin', body: { package_id, currency, amount: 9_900, effective_from: future() } });
    const p = await r.json<{ id: string; updated_at: string }>();
    expect((await http('POST', `/billing/prices/${p.id}/withdraw`, { role: 'admin', body: { expected_updated_at: 'stale' } })).status).toBe(409);
    await ok(http('POST', `/billing/prices/${p.id}/withdraw`, { role: 'admin', body: { expected_updated_at: p.updated_at } }));
    expect(await env.DB.prepare('SELECT deleted_at FROM price_list WHERE id=?1').bind(p.id).first('deleted_at')).toEqual(expect.any(String));
    expect((await http('POST', `/billing/prices/${p.id}/withdraw`, { role: 'admin', body: { expected_updated_at: p.updated_at } })).status).toBe(404);
    const confirmedId = 'pl_test_' + ulid(), at = new Date().toISOString();
    await run('INSERT INTO price_list(id,package_id,currency,amount,effective_from,created_at,updated_at) VALUES(?1,?2,?3,500,?4,?5,?5)', confirmedId, package_id, currency, addDays(future(), 7), at);
    await run("UPDATE price_list SET confirmed_by='u_owner',confirmed_at=?2,updated_at=?2 WHERE id=?1", confirmedId, at);
    expect((await http('POST', `/billing/prices/${confirmedId}/withdraw`, { role: 'owner', body: { expected_updated_at: at } })).status).toBe(409);
  });

  it('a deactivated package takes no new price and owner/admin can toggle it', async () => {
    const pkg = await env.DB.prepare('SELECT updated_at FROM packages WHERE id=?1').bind(package_id).first<{ updated_at: string }>();
    expect((await http('PATCH', `/subscriptions/packages/${package_id}`, { role: 'sales', body: { active: false, expected_updated_at: pkg!.updated_at } })).status).toBe(403);
    expect((await http('PATCH', `/subscriptions/packages/${package_id}`, { role: 'admin', body: { active: false, expected_updated_at: 'old' } })).status).toBe(409);
    const off = await ok<{ active: boolean; updated_at: string }>(http('PATCH', `/subscriptions/packages/${package_id}`, { role: 'admin', body: { active: false, expected_updated_at: pkg!.updated_at } }));
    expect(off.active).toBe(false);
    expect(await audits('packages', package_id)).toContain('update');
    expect((await http('POST', '/billing/prices', { role: 'admin', body: { package_id, currency, amount: 1_000, effective_from: future() } })).status).toBe(409);
    const on = await ok<{ active: boolean }>(http('PATCH', `/subscriptions/packages/${package_id}`, { role: 'owner', body: { active: true, expected_updated_at: off.updated_at } }));
    expect(on.active).toBe(true);
  });
});

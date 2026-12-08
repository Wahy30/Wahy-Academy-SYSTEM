import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { cardInput, createCard, n, req, resetFamilies } from './support/families-harness';
import { expectErrorBody } from './support/reason-body';

beforeEach(resetFamilies);
describe('strict request input (fictional fixtures)', () => {
  it('rejects non-boolean user active before writing any user', async () => {
    const body = { name: 'Fake User', username: 'fake.strict', email: 'fake.strict@example.test', password: 'Fake-password-123', role: 'sales' };
    const before = await n('SELECT COUNT(*) AS n FROM users');
    for (const active of ['false', 'true', 0, 1, null]) {
      const r = await req('POST', '/users', 'owner', { ...body, active });
      expect(r.status).toBe(400); expectErrorBody(r.json, 'validation', 'active must be true or false');
      expect(await n('SELECT COUNT(*) AS n FROM users')).toBe(before);
    }
    expect(await req('POST', '/users', 'owner', body)).toMatchObject({ status: 201, json: { user: { active: true } } });
  });
  it.each([['subscriptions', 'subscriptions'], ['trials', 'trials'], ['lessons', 'lessons'], ['users', 'users']] as const)('%s uses canonical integer limits', async (path, key) => {
    for (const raw of ['5.9', '0x10', '1e2', '+5', 'abc', '0', '-1', 'Infinity', '201', ' 5', '05', '9007199254740993']) {
      expect(await req('GET', '/'+path+'?limit='+encodeURIComponent(raw), 'owner')).toMatchObject({ status: 400, json: { error: { code: 'validation' } } });
    }
    for (const raw of ['1', '25', '200', '']) {
      const r = await req('GET', '/'+path+'?limit='+raw, 'owner');
      expect(r.status).toBe(200); expect(Array.isArray(r.json[key])).toBe(true);
      if (raw) expect(r.json[key].length).toBeLessThanOrEqual(Number(raw));
    }
    expect((await req('GET', '/'+path, 'owner')).status).toBe(200);
  });
  it('rejects string primary flags for family creation and contact add/edit', async () => {
    const invalid = { phone: '+12025550171', relation: 'mother', is_primary: 'false' };
    expect(await req('POST', '/families', 'admin', cardInput(invalid.phone, { contacts: [invalid] }))).toMatchObject({ status: 400, json: { error: { code: 'validation' } } });
    const f = await createCard('+12025550172'), contact = f.contacts[0];
    expect(await req('POST', '/families/'+f.family.id+'/contacts', 'admin', invalid)).toMatchObject({ status: 400, json: { error: { code: 'validation' } } });
    expect(await req('PATCH', '/families/'+f.family.id+'/contacts/'+contact.id, 'admin', { is_primary: 'false', expected_updated_at: contact.updated_at })).toMatchObject({ status: 400, json: { error: { code: 'validation' } } });
    expect(await n('SELECT COUNT(*) AS n FROM family_contacts WHERE family_id=? AND deleted_at IS NULL', f.family.id)).toBe(1);
  });
  it('rejects non-boolean trial group flags even if the other flag is true', async () => {
    for (const body of [{ group_link_sent: 'false', group_joined: true }, { group_link_sent: true, group_joined: 'false' }]) {
      expect(await req('POST', '/trials/'+ulid()+'/group', 'admin', body)).toMatchObject({ status: 400, json: { error: { code: 'validation' } } });
    }
  });
  it('real merge hides the target of new own-scope requests and preserves exact creator replay', async () => {
    const source = await createCard('+12025550173', { assignee_id: 'u_sales' });
    const target = await createCard('+12025550174', { assignee_id: 'u_sales2' });
    const f = source.family.id, g = target.family.id, i = ulid(), at = new Date().toISOString();
    await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(i,f,at).run();
    const body = { family_id: f, amount: 100, currency: 'USD', paid_at: at, idempotency_key: crypto.randomUUID(), allocations: [{ invoice_id: i, amount: 100 }] };
    const path = '/billing/payment-requests', first = await req('POST', path, 'sales', body);
    expect(first).toMatchObject({ status: 200, json: { request_id: expect.any(String), status: 'pending' } });
    const stamp = async (id: string) => (await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(id).first<{updated_at:string}>())!.updated_at;
    expect((await req('POST', '/families/'+g+'/merge', 'admin', { source_family_id: f, expected_updated_at: await stamp(g), source_expected_updated_at: await stamp(f) })).status).toBe(200);
    expect(await env.DB.prepare('SELECT deleted_at,merged_into_id FROM families WHERE id=?1').bind(f).first()).toMatchObject({ deleted_at: expect.any(String), merged_into_id: g });
    expect(await env.DB.prepare('SELECT family_id FROM payment_requests WHERE id=?1').bind(first.json.request_id).first()).toEqual({ family_id: g });
    const fresh = await req('POST', path, 'sales', { ...body, idempotency_key: crypto.randomUUID() });
    expect(fresh.status).toBe(404); expectErrorBody(fresh.json, 'not_found', 'family not found');
    expect(JSON.stringify(fresh.json)).not.toContain(g);
    expect(await req('POST', path, 'sales', body)).toEqual(first);
    expect(await n('SELECT COUNT(*) AS n FROM payment_requests')).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM payments')).toBe(0);
  });
});

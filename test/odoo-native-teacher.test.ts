// Experiment only. Real app.fetch, real session cookies and migrated local D1.
// No remote bindings, deployments or production records.
// @ts-expect-error The experimental native Odoo bridge is shared JS, not a TypeScript module.
import { teacherBridge, MODEL } from '../experiments/odoo-native/teacher_adapter.mjs';
import { beforeEach, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { resetFamilies } from './support/families-harness';
import { seedUser, loginFull, send } from './support/auth-harness';

beforeEach(resetFamilies);

async function setup() {
  const owner = await seedUser('owner', { totp: true });
  const ownerCookie = await loginFull(owner, '203.0.113.21');
  const teacher = await seedUser('teacher');
  const teacherCookie = await loginFull(teacher, '203.0.113.22');
  const input = { name: 'Native fixture', gender: 'male', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600 };
  const mine = await send('POST', '/teachers', { cookie: ownerCookie, body: { ...input, user_id: teacher.id } });
  expect(mine.status).toBe(201);
  const other = await send('POST', '/teachers', { cookie: ownerCookie, body: { ...input, name: 'Other fixture' } });
  expect(other.status).toBe(201);
  return { ownerCookie, teacherCookie, mine: mine.json.teacher, other: other.json.teacher };
}

function bridge(cookie: string | null, id: string, other: string, loseReceipt = false) {
  let writes = 0;
  const call = teacherBridge({
    ids: new Map([[1, id], [2, other]]),
    request: async (method: string, path: string, body?: unknown) => {
      if (!path.startsWith('/api/teachers/')) throw new Error('Unexpected bridge route');
      if (method === 'PATCH') writes++;
      const r = await send(method, path.slice('/api'.length), { cookie, body });
      if (r.status !== 200) throw Object.assign(new Error('Worker rejected request'), { status: r.status });
      // Fault injection only after a successful REAL Worker response.
      if (method === 'PATCH' && loseReceipt) throw new Error('Injected lost acknowledgement');
      return r.json;
    },
  });
  const rpc = (method: string, args: unknown[]) => call({
    model: MODEL, method, args, kwargs: { specification: { name: {}, max_weekly_minutes: {}, display_name: {} } },
  });
  return { rpc, writes: () => writes };
}

it('native bridge saves through authenticated Worker and verifies persisted D1 fields', async () => {
  const f = await setup();
  const b = bridge(f.ownerCookie, f.mine.id, f.other.id);
  expect(await b.rpc('web_read', [[1]])).toEqual([{ id: 1, name: 'Native fixture', max_weekly_minutes: 600, display_name: 'Native fixture' }]);
  expect(await b.rpc('web_save', [[1], { name: 'Saved fixture', max_weekly_minutes: 720 }])).toEqual([{ id: 1, name: 'Saved fixture', max_weekly_minutes: 720, display_name: 'Saved fixture' }]);
  const row = await env.DB.prepare('SELECT name, max_weekly_minutes, user_id, updated_at FROM teachers WHERE id = ?1').bind(f.mine.id).first();
  expect(row).toMatchObject({ name: 'Saved fixture', max_weekly_minutes: 720, user_id: f.mine.user_id });
  expect(row?.updated_at).not.toBe(f.mine.updated_at);
  expect(b.writes()).toBe(1);
});

it('real teacher session can read only own record and cannot write its profile', async () => {
  const f = await setup();
  const b = bridge(f.teacherCookie, f.mine.id, f.other.id);
  await expect(b.rpc('web_read', [[2]])).rejects.toMatchObject({ status: 404 });
  await b.rpc('web_read', [[1]]);
  await expect(b.rpc('web_save', [[1], { name: 'Forbidden edit' }])).rejects.toMatchObject({ status: 403 });
  expect((await env.DB.prepare('SELECT name FROM teachers WHERE id = ?1').bind(f.mine.id).first())?.name).toBe('Native fixture');
});

it('two independent bridge snapshots cannot silently rebase a conflicting edit', async () => {
  const f = await setup();
  const a = bridge(f.ownerCookie, f.mine.id, f.other.id);
  const b = bridge(f.ownerCookie, f.mine.id, f.other.id);
  await a.rpc('web_read', [[1]]);
  await b.rpc('web_read', [[1]]);
  await a.rpc('web_save', [[1], { name: 'First edit' }]);
  await expect(b.rpc('web_save', [[1], { name: 'Stale edit' }])).rejects.toMatchObject({ status: 409 });
  expect((await env.DB.prepare('SELECT name FROM teachers WHERE id = ?1').bind(f.mine.id).first())?.name).toBe('First edit');
});

it('lost write receipt is not reported as success; stale retry cannot overwrite the committed write', async () => {
  const f = await setup();
  const b = bridge(f.ownerCookie, f.mine.id, f.other.id, true);
  await b.rpc('web_read', [[1]]);
  await expect(b.rpc('web_save', [[1], { name: 'Committed without receipt' }])).rejects.toThrow('Injected lost acknowledgement');
  expect(b.writes()).toBe(1); // No automatic retry.
  const after = await env.DB.prepare('SELECT name, updated_at FROM teachers WHERE id = ?1').bind(f.mine.id).first();
  expect(after?.name).toBe('Committed without receipt');
  await expect(b.rpc('web_save', [[1], { name: 'Unsafe stale retry' }])).rejects.toMatchObject({ status: 409 });
  expect(await env.DB.prepare('SELECT name, updated_at FROM teachers WHERE id = ?1').bind(f.mine.id).first()).toEqual(after);
  expect(await b.rpc('web_read', [[1]])).toEqual([{ id: 1, name: 'Committed without receipt', max_weekly_minutes: 600, display_name: 'Committed without receipt' }]);
});

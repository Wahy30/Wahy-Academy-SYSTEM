// Experiment only. Real app.fetch, real session cookies and migrated local D1.
// No remote bindings, deployments or production records.
// @ts-expect-error The experimental native Odoo bridge is shared JS, not a TypeScript module.
import { teacherBridge, MODEL } from '../experiments/odoo-native/teacher_adapter.mjs';
import { beforeEach, expect, it, vi } from 'vitest';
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
  return { owner, ownerCookie, teacherCookie, mine: mine.json.teacher, other: other.json.teacher };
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
  const audit = await env.DB.prepare(
    "SELECT actor, before_json, after_json FROM audit_log WHERE entity = 'teachers' AND entity_id = ?1 AND action = 'update'",
  ).bind(f.mine.id).all<{ actor: string; before_json: string; after_json: string }>();
  expect(audit.results.map((entry) => ({
    actor: entry.actor, before: JSON.parse(entry.before_json), after: JSON.parse(entry.after_json),
  }))).toEqual([{
    actor: `user:${f.owner.id}`,
    before: { name: 'Native fixture', max_weekly_minutes: 600 },
    after: { name: 'Saved fixture', max_weekly_minutes: 720 },
  }]);
});

it('real teacher session can read only own record and cannot write its profile', async () => {
  const f = await setup();
  const b = bridge(f.teacherCookie, f.mine.id, f.other.id);
  await expect(b.rpc('web_read', [[2]])).rejects.toMatchObject({ status: 404 });
  await b.rpc('web_read', [[1]]);
  await expect(b.rpc('web_save', [[1], { name: 'Forbidden edit' }])).rejects.toMatchObject({ status: 403 });
  expect((await env.DB.prepare('SELECT name FROM teachers WHERE id = ?1').bind(f.mine.id).first())?.name).toBe('Native fixture');
});

it('concurrent edits from owner and admin allow exactly one commit', async () => {
  const f = await setup();
  const a = bridge(f.ownerCookie, f.mine.id, f.other.id);
  const admin = await seedUser('admin', { totp: true });
  const b = bridge(await loginFull(admin, '203.0.113.23'), f.mine.id, f.other.id);
  await a.rpc('web_read', [[1]]);
  await b.rpc('web_read', [[1]]);
  const edits = ['Owner edit', 'Admin edit'];
  const results = await Promise.allSettled([
    a.rpc('web_save', [[1], { name: edits[0] }]),
    b.rpc('web_save', [[1], { name: edits[1] }]),
  ]);
  const winner = results.findIndex((result) => result.status === 'fulfilled');
  expect(winner).toBeGreaterThanOrEqual(0);
  expect(results[1 - winner]).toMatchObject({ status: 'rejected', reason: { status: 409 } });
  expect((await env.DB.prepare('SELECT name FROM teachers WHERE id = ?1').bind(f.mine.id).first())?.name).toBe(edits[winner]);
  const audit = await env.DB.prepare(
    "SELECT actor FROM audit_log WHERE entity = 'teachers' AND entity_id = ?1 AND action = 'update'",
  ).bind(f.mine.id).all();
  expect(audit.results).toEqual([{ actor: `user:${winner === 0 ? f.owner.id : admin.id}` }]);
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

it.each(['accountant', 'sales', 'coordinator'] as const)('%s can read across teachers but cannot write profiles', async (role) => {
  const f = await setup();
  const user = await seedUser(role, { totp: true });
  const b = bridge(await loginFull(user), f.mine.id, f.other.id);
  expect(await b.rpc('web_read', [[2]])).toEqual([{ id: 2, name: 'Other fixture', max_weekly_minutes: 600, display_name: 'Other fixture' }]);
  await expect(b.rpc('web_save', [[2], { name: 'Forbidden edit' }])).rejects.toMatchObject({ status: 403 });
  expect((await env.DB.prepare('SELECT name FROM teachers WHERE id = ?1').bind(f.other.id).first())?.name).toBe('Other fixture');
});

it('rejects anonymous, marketing, and revoked sessions at the Worker', async () => {
  const f = await setup();
  const anonymous = bridge(null, f.mine.id, f.other.id);
  await expect(anonymous.rpc('web_read', [[1]])).rejects.toMatchObject({ status: 401 });
  const marketing = await seedUser('marketing', { totp: true });
  const denied = bridge(await loginFull(marketing), f.mine.id, f.other.id);
  await expect(denied.rpc('web_read', [[1]])).rejects.toMatchObject({ status: 403 });

  const active = bridge(f.ownerCookie, f.mine.id, f.other.id);
  await active.rpc('web_read', [[1]]);
  expect((await send('POST', '/auth/logout', { cookie: f.ownerCookie })).status).toBe(200);
  await expect(active.rpc('web_save', [[1], { name: 'Logged-out edit' }])).rejects.toMatchObject({ status: 401 });
  expect((await env.DB.prepare('SELECT name FROM teachers WHERE id = ?1').bind(f.mine.id).first())?.name).toBe('Native fixture');
});

it('a profile write advances its version even when the clock has not ticked', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const f = await setup();
    const a = bridge(f.ownerCookie, f.mine.id, f.other.id);
    const b = bridge(f.ownerCookie, f.mine.id, f.other.id);
    await a.rpc('web_read', [[1]]);
    await b.rpc('web_read', [[1]]);
    await a.rpc('web_save', [[1], { name: 'First edit at the same instant' }]);
    await expect(b.rpc('web_save', [[1], { name: 'Stale edit' }])).rejects.toMatchObject({ status: 409 });
    const row = await env.DB.prepare('SELECT name, updated_at FROM teachers WHERE id = ?1').bind(f.mine.id).first();
    expect(row?.name).toBe('First edit at the same instant');
    expect(Date.parse(String(row?.updated_at))).toBeGreaterThan(Date.parse(f.mine.updated_at));

    const join = await send('POST', `/teachers/${f.mine.id}/default-join-url`, {
      cookie: f.teacherCookie, body: { default_join_url: 'https://zoom.us/j/123456789' },
    });
    expect(join.status).toBe(200);
    expect(Date.parse(join.json.teacher.updated_at)).toBeGreaterThan(Date.parse(String(row?.updated_at)));
    const suspended = await send('POST', `/teachers/${f.mine.id}/suspend`, {
      cookie: f.ownerCookie,
      body: { expected_updated_at: join.json.teacher.updated_at, reason_key: 'other', note: 'Synthetic verification' },
    });
    expect(suspended.status).toBe(200);
    expect(suspended.json.teacher.active).toBe(false);
    expect(Date.parse(suspended.json.teacher.updated_at)).toBeGreaterThan(Date.parse(join.json.teacher.updated_at));
  } finally {
    vi.useRealTimers();
  }
});

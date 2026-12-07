// H-02: task assignee eligibility follows the owner-edited role matrix, not the built-in defaults. Synthetic data only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { call, count } from './support/harness';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { ROLE_PERMISSION_SETTING, forgetOverrides } from '../src/modules/core/role-permissions';

const due = '2030-01-15T12:00:00.000Z';
const create = (family: string) => call(frt, 'POST', '/api/tasks', { role: 'admin', body: { idempotency_key: crypto.randomUUID(), scope: 'family', type_key: 'followup', family_id: family, teacher_id: null, assignee_id: 'u_sales', due_at: due } });
const snapshot = () => Promise.all(['tasks', 'task_write_requests', 'audit_log', 'events'].map((t) => count('SELECT COUNT(*) AS n FROM ' + t)));
const override = (value: unknown) => env.DB.prepare('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)').bind(ulid(), ROLE_PERMISSION_SETTING, JSON.stringify(value), new Date().toISOString()).run();
const clear = async () => { await env.DB.prepare('DELETE FROM settings WHERE key=?1').bind(ROLE_PERMISSION_SETTING).run(); forgetOverrides(); };

beforeEach(async () => { await resetFamilies(); await clear(); });
afterEach(clear);

it('an assignee whose role lost tasks.read in the effective matrix is rejected without writes', async () => {
  const family = (await createCard('+12125550171', { assignee_id: 'u_sales' })).family.id;
  await override({ sales: { 'tasks.read': null } });
  const before = await snapshot();
  expect((await create(family)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('the default matrix still allows the same assignment (role matrix unchanged)', async () => {
  const family = (await createCard('+12125550172', { assignee_id: 'u_sales' })).family.id;
  expect((await create(family)).status).toBe(201);
});

// H: قايمة المرشحين في الواجهة بتاخد receives_tasks من /users — نفس القاعدة اللي الكتابة بتتحقق بيها.
const receives = async () => {
  const r = await call(frt, 'GET', '/api/users', { role: 'owner' });
  expect(r.status).toBe(200);
  const body = await r.json() as { users: { id: string; receives_tasks: boolean }[] };
  return new Map(body.users.map((u) => [u.id, u.receives_tasks]));
};

it('the users directory marks task receivers from the effective matrix, and flips with the override', async () => {
  const family = (await createCard('+12125550173', { assignee_id: 'u_sales' })).family.id;
  expect((await receives()).get('u_sales')).toBe(true);
  await override({ sales: { 'tasks.read': null } });
  expect((await receives()).get('u_sales')).toBe(false);
  // the list and the write agree: the hidden candidate is also rejected on write
  expect((await create(family)).status).toBe(400);
});

it('roles outside the task roles are never offered, whatever the matrix says', async () => {
  await override({ marketing: { 'tasks.read': 'all' } });
  const users = (await (await call(frt, 'GET', '/api/users', { role: 'owner' })).json() as { users: { role: string; receives_tasks: boolean }[] }).users;
  expect(users.some((u) => u.role === 'marketing')).toBe(true);
  for (const u of users.filter((x) => ['marketing', 'teacher', 'accountant'].includes(x.role))) expect(u.receives_tasks).toBe(false);
});

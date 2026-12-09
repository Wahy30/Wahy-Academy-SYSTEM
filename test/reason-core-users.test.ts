// ٨ ديسمبر ٢٠٢٦ — core/users: ٨ مواضع كانت بترمي خطأ من غير سبب (الدور، الحالة، السجل
// المش موجود، كود التحقق، والجلسة). كل واحد بقى له سبب من القاموس.
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const hit = async (method: string, path: string, body?: unknown, role: string | null = 'owner') => {
  const res = await call(frt, method, '/api' + path, { role: role as any, body });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const reason = (r: { json: any }) => r.json?.error?.reason;

it('دور مش معروف ← field_invalid_format على خانة الدور', async () => {
  const r = await hit('POST', '/users', { username: 'new_staff_1', name: 'موظف', role: 'superuser' });
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('field_invalid_format');
  expect(r.json.error.field).toBe('role');
});

it('حالة الحساب مش صح ← field_invalid_format على خانة الحالة', async () => {
  const r = await hit('POST', '/users', { username: 'new_staff_2', name: 'موظف', role: 'teacher', active: 'yes' });
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('field_invalid_format');
  expect(r.json.error.field).toBe('active');
});

it('حساب مش موجود ← not_found', async () => {
  const r = await hit('PATCH', '/users/u_missing_xyz', { active: true });
  expect(r.status).toBe(404);
  expect(reason(r)).toBe('not_found');
});

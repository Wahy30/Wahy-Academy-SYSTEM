// ٨ ديسمبر ٢٠٢٦ — trials (١٠) وteachers (١٥): مواضع كانت بترمي خطأ من غير سبب،
// منهم مساعدين `fail` في الموديولين اللي بيبعتوا رسالة إنجليزي من غير كود.
import { expect, it } from 'vitest';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const hit = async (method: string, path: string, body?: unknown, role: string | null = 'owner') => {
  const res = await call(frt, method, '/api' + path, { role: role as any, body });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const reason = (r: { json: any }) => r.json?.error?.reason;

it('تجربة مش موجودة ← not_found بسبب مفهوم', async () => {
  const r = await hit('GET', '/trials/t_missing_xyz');
  expect(r.status).toBe(404);
  expect(reason(r)).toBe('not_found');
});

it('حجز تجربة بجسم ناقص ← field_invalid_format مش رسالة المساعد الإنجليزية', async () => {
  const r = await hit('POST', '/trials', {});
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('field_invalid_format');
});

it('مدرّس مش موجود ← not_found بسبب مفهوم', async () => {
  const r = await hit('GET', '/teachers/t_missing_xyz');
  expect(r.status).toBe(404);
  expect(reason(r)).toBe('not_found');
});

it('إنشاء مدرّس بجسم ناقص ← سبب مفهوم من القاموس', async () => {
  const r = await hit('POST', '/teachers', {});
  expect(r.status).toBe(400);
  expect(['field_required', 'field_invalid_format']).toContain(reason(r));
});

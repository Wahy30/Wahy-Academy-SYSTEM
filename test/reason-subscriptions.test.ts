// ٨ ديسمبر ٢٠٢٦ — موديول subscriptions: ٢٠ موضع كانوا بيرموا خطأ من غير سبب.
// أهمهم اتنين مساعدين بيبعتوا رسالة إنجليزي من غير كود: `fail` في booking.ts و`invalid` في progress.ts.
import { expect, it } from 'vitest';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const hit = async (method: string, path: string, body?: unknown, role: string | null = 'owner') => {
  const res = await call(frt, method, '/api' + path, { role: role as any, body });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const reason = (r: { json: any }) => r.json?.error?.reason;

it('شهر مش بصيغة صحيحة في تقارير التقدم ← field_invalid_format على month', async () => {
  const r = await hit('GET', '/progress-reports?month=2026-13');
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('field_invalid_format');
  expect(r.json.error.field).toBe('month');
});

it('حالة مش معروفة في تقارير التقدم ← field_invalid_format على status', async () => {
  const r = await hit('GET', '/progress-reports?status=bogus');
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('field_invalid_format');
  expect(r.json.error.field).toBe('status');
});

it('جسم تقرير ناقص ← سبب من القاموس بدل رسالة المساعد الإنجليزية', async () => {
  const r = await hit('POST', '/progress-reports', {});
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('field_invalid_format');
  expect(typeof r.json.error.field).toBe('string');
});

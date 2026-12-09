// ٨ ديسمبر ٢٠٢٦ — billing عبر HTTP بمستخدم حقيقي في الجدول (بوابة finance-auth بتقرا `users`).
// ده اللي كان ناقص في reason-billing.test.ts: التست ده بيوصل للمسارات اللي بترمي «سعر/فاتورة مش موجودة».
import { beforeAll, expect, it } from 'vitest';
import { call } from './support/harness';
import { frt } from './support/families-harness';
import { seedFinanceUsers } from './support/finance-user';

beforeAll(seedFinanceUsers);
const hit = async (method: string, path: string, role: string | null = 'owner') => {
  const res = await call(frt, method, '/api' + path, { role: role as any });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const reason = (r: { json: any }) => r.json?.error?.reason;

it('سعر مش موجود ← not_found', async () => {
  const r = await hit('GET', '/billing/prices/p_missing_xyz');
  expect(r.status).toBe(404);
  expect(reason(r)).toBe('not_found');
});

it('إنشاء سعر بجسم ناقص ← سبب مفهوم من القاموس', async () => {
  const res = await call(frt, 'POST', '/api/billing/prices', { role: 'owner' as any, body: {} });
  const j = (await res.json().catch(() => null)) as any;
  expect(res.status).toBe(400);
  expect(['field_invalid_format', 'field_required', 'field_unknown']).toContain(j?.error?.reason);
});

it('إرجاع فاتورة لمسودة من غير سبب مكتوب ← field_invalid_format على why', async () => {
  const res = await call(frt, 'POST', '/api/billing/invoices/01JZZZZZZZZZZZZZZZZZZZZZZZ/return-to-draft', { role: 'owner' as any, body: {} });
  const j = (await res.json().catch(() => null)) as any;
  expect({ status: res.status, reason: j?.error?.reason, field: j?.error?.field }).toEqual({
    status: 400,
    reason: 'field_invalid_format',
    field: 'why',
  });
});

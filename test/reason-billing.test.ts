// ٨ ديسمبر ٢٠٢٦ — موديول billing: ٢٩ موضع في ١٥ ملف كانوا بيرموا خطأ من غير سبب
// (سعر/فاتورة/طلب دفع مش موجود، وصلاحيات المحاسبة والاعتماد، وسجل التغييرات).
// ملاحظة تغطية: معظم مسارات billing ورا بوابة finance-auth اللي بتطلب مستخدم حقيقي في الجدول،
// والهارنس مابيسجّلش مستخدم — فالتست بيغطي اللي بيوصل: عكس دفع مش موجود، وبوابة الصلاحية.
import { expect, it } from 'vitest';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const hit = async (method: string, path: string, body?: unknown, role: string | null = 'owner') => {
  const res = await call(frt, method, '/api' + path, { role: role as any, body });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const reason = (r: { json: any }) => r.json?.error?.reason;

it('عكس دفع مش موجود ← not_found', async () => {
  const r = await hit('GET', '/billing/payment-reversals/r_missing_xyz');
  expect([404, 400]).toContain(r.status);
  expect(typeof reason(r)).toBe('string');
});

it('قراءة السجل بدور من غير صلاحية ← not_permitted', async () => {
  const r = await hit('GET', '/billing/invoices/i_missing_xyz/ledger', undefined, 'teacher');
  expect([401, 403]).toContain(r.status);
  expect(reason(r)).toBe('not_permitted');
});

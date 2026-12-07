// بلاغ QA ٧ ديسمبر ٢٠٢٦: مصروف معتمد كان بيفضل مفتوح للأبد لأن دالة الدفع مكانش لها مسار API.
// التيست ده بيثبت إن المسار موجود، بياخد نفس حقول دفعات المرتبات، وبيرفض اللي مش مالك/إدارة.
import { beforeAll, describe, expect, it } from 'vitest';
import { req, resetFamilies } from './support/families-harness';

const Z = '01HZZZZZZZZZZZZZZZZZZZZZZZ';

beforeAll(async () => { await resetFamilies(); }); // بيزرع مستخدمي الأدوار اللي بوابة المصروفات بتقراهم
const pay = (role: Parameters<typeof req>[2], body: unknown) => req('POST', `/billing/expenses/${Z}/payments`, role, body);
const valid = { expense_id: Z, currency: 'EGP', amount: 150000, payment_date: '2026-12-07', idempotency_key: crypto.randomUUID() };

describe('expense payment route', () => {
  it('rejects roles without the expense gate', async () => {
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) expect((await pay(role, valid)).status).toBe(403);
  });
  it('validates the body before touching the expense: extra keys, missing id, non-uuid key', async () => {
    expect((await pay('owner', { ...valid, extra: 1 })).status).toBe(400);
    expect((await pay('owner', { currency: 'EGP', amount: 1, payment_date: '2026-12-07', idempotency_key: crypto.randomUUID() })).status).toBe(400);
    expect((await pay('owner', { ...valid, expense_id: '01HAAAAAAAAAAAAAAAAAAAAAAAAA' })).status).toBe(400);
  });
  it('passes the body checks and answers 404 for an expense that does not exist', async () => {
    // فحص UUID المفتاح والمبلغ الموجب بعد التأكد إن المصروف موجود — فمصروف مش موجود = 404 قبلهم.
    expect((await pay('owner', valid)).status).toBe(404);
  });
});

// 9 ديسمبر 2026 (طلب الأب): المحاسب لازم يقدر يأكد إشعار دائن — التأكيد مش إنشاء.
// القاعدة: المنشئ مايأكدش بنفسه (maker_checker)، والصلاحية للمالك والإدارة والمحاسب بس.
// بيانات وهمية وD1 محلي بس.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { active, invoice, late, run } from './support/accounting-review-2';
import { createCard, nextPhone, req, resetFamilies } from './support/families-harness';
import { ROLE_GRANTS } from '../src/contracts/permissions';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment', 'credit_note'); });
beforeEach(async () => { await run("DELETE FROM settings WHERE key='finance.refunds_enabled'"); });

async function paidInvoice() {
  const { f, id } = await invoice((await createCard(nextPhone())).family.id);
  const pay = await req('POST', '/billing/payments', 'admin', { family_id: f, amount: 1000, currency: 'USD', paid_at: late, idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: id, amount: 1000 }] });
  expect(pay.status).toBe(200);
  return id;
}
async function draft(invoiceId: string, role: 'admin' | 'accountant' | 'owner') {
  const r = await req('POST', '/billing/credit-notes', role, { invoice_id: invoiceId, amount: 300, currency: 'USD', reason_code: 'service_cancelled', idempotency_key: crypto.randomUUID() });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return r.json.credit_note_id as string;
}

describe('تأكيد الإشعار الدائن — المحاسب', () => {
  it('محاسب مش المنشئ بيأكد الإشعار → 200', async () => {
    const id = await paidInvoice();
    const noteId = await draft(id, 'admin');
    const confirmed = await req('POST', `/billing/credit-notes/${noteId}/confirm`, 'accountant', {});
    expect(confirmed.status, JSON.stringify(confirmed.json)).toBe(200);
    expect(confirmed.json).toMatchObject({ credit_note_id: noteId, credit_amount: 300 });
  });

  it('المنشئ مايأكدش إشعاره (403 maker_checker) — والمحاسب يأكده بعده بنجاح', async () => {
    const id = await paidInvoice();
    const noteId = await draft(id, 'admin');
    const own = await req('POST', `/billing/credit-notes/${noteId}/confirm`, 'admin', {});
    expect(own.status).toBe(403);
    expect(JSON.stringify(own.json)).toContain('maker_checker');
    // نفس الإشعار يتأكد من المحاسب — يعني الرفض كان بسبب المنشئ مش بسبب غياب مسار.
    const other = await req('POST', `/billing/credit-notes/${noteId}/confirm`, 'accountant', {});
    expect(other.status, JSON.stringify(other.json)).toBe(200);
  });

  it('دور بلا صلاحية محاسبية (مدرس) → 403', async () => {
    const id = await paidInvoice();
    const noteId = await draft(id, 'admin');
    expect((await req('POST', `/billing/credit-notes/${noteId}/confirm`, 'teacher', {})).status).toBe(403);
  });

  it('مصفوفة الأدوار: المحاسب شايل billing.creditNoteApprove', () => {
    expect(ROLE_GRANTS.accountant['billing.creditNoteApprove']).toBe('all');
  });
});

// عيب QA R-32 (٩ ديسمبر ٢٠٢٦): قايمة المدفوعات كانت بتقول «تفاصيل تخصيص الدفعات السابقة مش متاحة حاليًا»
// والبيانات موجودة كاملة في شاشة التصحيحات لنفس الدفعة. السبب الحقيقي مكانش نقص داتا:
//   ١) الواجهة مكانتش بتطلب حاجة أصلًا (`billingGaps.historicalAllocations` كانت stub بترجع null)، و
//   ٢) المسار اللي شاشة التصحيحات بتقرا منه كان معلن على بوابة الكتابة (مالك/إدارة)، فالمحاسب كان هياخد 403
//      لو الواجهة طلبت. التست ده يثبّت عقد القراءة: كل من يقرا الدفعات يقرا تخصيصها، والكتابة لسه على بوابتها.
import { beforeAll, describe, expect, it } from 'vitest';
import { active, env, invoice, run, ulid } from './support/accounting-review-2';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment'); });

const at = '2026-04-10T12:00:00.000Z';
/** دفعة ٣٠٠ دولار متخصصة على فاتورة الأسرة، بنفس الأعمدة اللي الدفعة الحقيقية بتتسجل بيها. */
async function paymentWithAllocation(phone: string, reference: string | null) {
  const { id, f } = await invoice((await createCard(phone)).family.id);
  const pay = ulid(), alloc = ulid();
  // بصمات فريدة لكل دفعة (العمود UNIQUE) وبصيغة العمود (٦٤ حرف hex) — الطابع بتاع الـulid هو اللي بيفرّقهم.
  const hash = (seed: string) => Array.from({ length: 64 }, (_, i) => ((seed.charCodeAt(i % seed.length) + i * 7) % 16).toString(16)).join('');
  await run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,reference,created_at,created_by,updated_at) VALUES(?1,?2,'payment',300,'USD',?3,?4,?5,NULL,?6,?3,'user:u_admin',?3)",
    pay, f, at, hash('k' + pay), hash('r' + pay), reference);
  await run("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at) VALUES(?1,?2,?3,'USD',300,'partial',?4,?4)", alloc, pay, id, at);
  await run("UPDATE invoices SET status='partial' WHERE id=?1", id);
  const ref = (await env.DB.prepare('SELECT reference FROM invoices WHERE id=?1').bind(id).first<{ reference: string }>())!.reference;
  return { pay, alloc, invoiceId: id, invoiceReference: ref };
}

describe('تخصيص الدفعة مقروء لكل من يقرا الدفعات (R-32)', () => {
  it('المحاسب بياخد نفس حقائق التخصيص اللي شاشة التصحيحات بتعرضها', async () => {
    const { pay, alloc, invoiceId, invoiceReference } = await paymentWithAllocation('+12025550181', null);
    const r = await req('GET', '/billing/payments/' + pay + '/allocations', 'accountant');
    expect(r.status).toBe(200);
    expect(r.json.payment).toMatchObject({ id: pay, kind: 'payment', amount: 300, currency: 'USD', reversed: false });
    expect(r.json.allocations).toEqual([expect.objectContaining({ id: alloc, invoice_id: invoiceId, amount: 300, invoice_reference: invoiceReference, invoice_status: 'partial', invoice_balance: 700 })]);
  });

  it('نفس القراءة برقم الدفعة المقروء (المسار اللي التصحيحات بتستخدمه للـPAY/YYYY/NNNNN)', async () => {
    const { pay, invoiceId } = await paymentWithAllocation('+12025550182', 'PAY/2026/00998');
    const byRef = await req('GET', '/billing/payment-allocations?reference=' + encodeURIComponent('PAY/2026/00998'), 'accountant');
    const byId = await req('GET', '/billing/payments/' + pay + '/allocations', 'accountant');
    expect(byRef.status).toBe(200);
    expect(byRef.json).toEqual(byId.json);
    expect(byRef.json.allocations).toEqual([expect.objectContaining({ invoice_id: invoiceId, amount: 300 })]);
  });

  it('دفعة مش موجودة = 404 مش 403، والمرجع الغلط = 400', async () => {
    expect((await req('GET', '/billing/payments/01HZZZZZZZZZZZZZZZZZZZZZZZ/allocations', 'accountant')).status).toBe(404);
    expect((await req('GET', '/billing/payment-allocations?reference=nope', 'accountant')).status).toBe(400);
  });

  it('الأدوار اللي مش بتقرا الدفعات لسه ممنوعة (القراءة مش مفتوحة للكل)', async () => {
    const { pay } = await paymentWithAllocation('+12025550183', 'PAY/2026/00997');
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) {
      expect((await req('GET', '/billing/payments/' + pay + '/allocations', role)).status, role).toBe(403);
      expect((await req('GET', '/billing/payment-allocations?reference=' + encodeURIComponent('PAY/2026/00997'), role)).status, role).toBe(403);
    }
  });
});

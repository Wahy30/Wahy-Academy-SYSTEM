// الخيار أ (قرار أحمد، التصميم المقفول #18): مفيش إلغاء مباشر للفاتورة الصادرة — إرجاع لمسودة ثم إلغاء البديلة،
// بصلاحية إلغاء صريحة للمالك أو أدمن مستوفي. بيانات وهمية وD1 محلي بس.
import { beforeAll, describe, expect, it } from 'vitest';
import { active, env, invoice, late } from './support/accounting-review-2';
import { expectErrorBody } from './support/reason-body';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment', 'credit_note', 'refund', 'journal_reversal'); });
const issued = async (phone: string) => invoice((await createCard(phone)).family.id);
const status = async (id: string) => (await env.DB.prepare('SELECT status FROM invoices WHERE id=?1').bind(id).first<{ status: string }>())!.status;
const voidRoute = (id: string, role: string, body: Record<string, unknown> = { reason_code: 'correction' }) => req('POST', `/billing/invoices/${id}/void`, role as never, body);
const returnRoute = (id: string, role: string, body: Record<string, unknown> = { reason: 'سبب مكتوب للاختبار' }) => req('POST', `/billing/invoices/${id}/return-to-draft`, role as never, body);

describe('الخيار أ: صلاحية إلغاء صريحة في المسارين', () => {
  it('المبيعات والتنسيق والتسويق بياخدوا 403 على الإلغاء والإرجاع لمسودة', async () => {
    const { id } = await issued('+12025550201');
    for (const role of ['sales', 'coordinator', 'marketing'] as const) {
      expect((await voidRoute(id, role)).status, role + ' void').toBe(403);
      expect((await returnRoute(id, role)).status, role + ' return').toBe(403);
    }
    expect(await status(id)).toBe('open');
  });
  it('المالك والإدارة بيمسكوا الإرجاع لمسودة', async () => {
    const owner = await issued('+12025550202');
    expect((await returnRoute(owner.id, 'owner')).status).toBe(200);
    expect(await status(owner.id)).toBe('void');
    const admin = await issued('+12025550203');
    expect((await returnRoute(admin.id, 'admin')).status).toBe(200);
    expect(await status(admin.id)).toBe('void');
  });
});

describe('الخيار أ: مفيش إلغاء مباشر للفاتورة الصادرة', () => {
  it('المسار القديم بيرفض للمالك والإدارة برسالة واضحة والفاتورة ما بتتغيرش', async () => {
    const { id } = await issued('+12025550204');
    for (const role of ['owner', 'admin'] as const) {
      const r = await voidRoute(id, role);
      expect(r.status, role).toBe(409);
      // عقد جسم الخطأ: الرسالة = نص السبب العربي من المصدر الواحد؛ شرح المسار البديل مش بيرجع في الجسم.
      expectErrorBody(r.json, 'conflict', 'الإلغاء المباشر للفاتورة الصادرة مقفول. المسار المعتمد: ارجع الفاتورة لمسودة، وبعدها الغي المسودة البديلة. ولو عليها دفعة سارية، اعكس الدفعة الأول من شاشة المدفوعات.', 'invalid_state');
    }
    expect(await status(id)).toBe('open');
  });
  it('فاتورة عليها دفعة سارية: الإرجاع مرفوض برسالة الدفعة، والإلغاء المباشر مرفوض', async () => {
    const { f, id } = await issued('+12025550205');
    const pay = await req('POST', '/billing/payments', 'admin', { family_id: f, amount: 1000, currency: 'USD', paid_at: late, idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: id, amount: 1000 }] });
    expect(pay.status).toBe(200);
    const back = await returnRoute(id, 'owner');
    expect(back.status).toBe(409);
    expect(back.json.error.message).toBe('الفاتورة عليها دفعات. مسار الإلغاء المعتمد: إشعار دائن. ارجع لصفحة الفاتورة واعمل إشعار دائن.');
    expect((await voidRoute(id, 'owner')).status).toBe(409);
    expect(await status(id)).toBe('paid');
  });
  // قرار 5 ديسمبر 2026 (ق3): الحالات التلاتة — مدفوعة كليًا وجزئيًا مرفوضتين بنفس الرسالة، وغير المدفوعة مسموحة.
  it('فاتورة مدفوعة جزئيًا: الإرجاع لمسودة مرفوض بنفس رسالة الإشعار الدائن', async () => {
    const { f, id } = await issued('+12025550206');
    const pay = await req('POST', '/billing/payments', 'admin', { family_id: f, amount: 400, currency: 'USD', paid_at: late, idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: id, amount: 400 }] });
    expect(pay.status).toBe(200);
    expect(await status(id)).toBe('partial');
    const back = await returnRoute(id, 'owner');
    expect(back.status).toBe(409);
    expect(back.json.error.message).toBe('الفاتورة عليها دفعات. مسار الإلغاء المعتمد: إشعار دائن. ارجع لصفحة الفاتورة واعمل إشعار دائن.');
    expect(await status(id)).toBe('partial');
  });
  it('فاتورة من غير أي دفعة: الإرجاع لمسودة مسموح زي ما هو', async () => {
    const { id } = await issued('+12025550207');
    const back = await returnRoute(id, 'owner');
    expect(back.status).toBe(200);
    expect(await status(id)).toBe('void');
  });
});

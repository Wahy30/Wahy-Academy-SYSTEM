// ٨ ديسمبر ٢٠٢٦: كل فرع في رفض تخصيص الدفعة بقى له سبب عربي بيسمّي الحالة الحقيقية.
// قبل التعديل الأربعة (فاتورة مش موجودة / أسرة تانية / عملة تانية / أرقام مخزّنة غلط) كانوا سبب واحد
// `invalid_state`، فالشاشة كانت بتقول «الإجراء مش متاح على السجل في حالته الحالية» — نص مبيقولش السبب.
// «مش موجودة» و«أسرة تانية» **نفس** السبب عن قصد: الرسالة مينفعش تكشف لموظف مبيعات إن رقم فاتورة
// موجود عند أسرة تانية (نفس تعليق الكود الأصلي).
import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { active, invoice, late } from './support/accounting-review-2';
import { createCard, req, resetFamilies } from './support/families-harness';
import { REASON_TEXT, reasonText } from '../src/shared/reason-text';
import { moneyText } from '../src/modules/billing/validation';
import { ulid } from '../src/shared/ulid';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment'); });

type Err = { error: { code: string; message: string; reason?: string; details?: Record<string, string> } };
const pay = (f: string, allocations: { invoice_id: string; amount: number }[], currency = 'USD') => ({
  family_id: f, amount: allocations.reduce((s, a) => s + a.amount, 0), currency, paid_at: late,
  idempotency_key: crypto.randomUUID(), txn_ref: null, allocations,
});
/** القراءة بس هي اللي بتتلوّث: نفس أسلوب test/billing-survivors.test.ts عشان نولّد صف أرقامه مش سليمة
 *  من غير ما نكتب في الداتابيز (قاعدة البيانات نفسها عندها CHECKs بتمنع الصف ده). */
function malformedRead(patch: Record<string, unknown>): D1Database {
  const real = env.DB, proxy = Object.create(real) as D1Database;
  proxy.prepare = (sql: string) => {
    const stmt = real.prepare(sql);
    if (!sql.includes('AS allocated FROM invoices')) return stmt;
    const wrapper = Object.create(stmt) as D1PreparedStatement;
    wrapper.bind = (...params: unknown[]) => {
      const bound = stmt.bind(...params), fake = Object.create(bound) as D1PreparedStatement;
      fake.all = (async () => {
        const result = await bound.all<Record<string, unknown>>();
        return { ...result, results: result.results.map((r) => ({ ...r, ...patch })) };
      }) as D1PreparedStatement['all'];
      return fake;
    };
    return wrapper;
  };
  return proxy;
}
const errorOf = (r: { json: unknown }) => (r.json as Err).error;

describe('سبب الرفض في تخصيص الدفعة — فرع فرع', () => {
  it('فاتورة مش موجودة ← invoice_not_allocatable ونص عربي بيسمّي الفاتورة', async () => {
    const f = (await createCard('+12025550301')).family.id;
    const r = await req('POST', '/billing/payments', 'admin', pay(f, [{ invoice_id: ulid(), amount: 100 }]));
    const e = errorOf(r);
    expect(r.status).toBe(409);
    expect(e.code).toBe('conflict');
    expect(e.reason).toBe('invoice_not_allocatable');
    expect(e.message).toBe(REASON_TEXT.invoice_not_allocatable);
    expect(/[A-Za-z]/.test(e.message)).toBe(false);
  }, 60000);

  it('فاتورة أسرة تانية ← نفس السبب ونفس النص بالحرف (مفيش كشف)', async () => {
    const mine = (await createCard('+12025550302')).family.id;
    const { id: foreign } = await invoice((await createCard('+12025550303')).family.id);
    const a = await req('POST', '/billing/payments', 'admin', pay(mine, [{ invoice_id: foreign, amount: 100 }]));
    const b = await req('POST', '/billing/payments', 'admin', pay(mine, [{ invoice_id: ulid(), amount: 100 }]));
    expect(errorOf(a).reason).toBe('invoice_not_allocatable');
    expect(errorOf(a).message).toBe(errorOf(b).message);
  }, 60000);

  it('عملة مختلفة ← currency_mismatch بنصه هو', async () => {
    const f = (await createCard('+12025550304')).family.id;
    const { id } = await invoice(f);
    const r = await req('POST', '/billing/payments', 'admin', pay(f, [{ invoice_id: id, amount: 100 }], 'EGP'));
    const e = errorOf(r);
    expect(r.status).toBe(409);
    expect(e.reason).toBe('currency_mismatch');
    expect(e.message).toBe(REASON_TEXT.currency_mismatch);
  }, 60000);

  it('أرقام الفاتورة مخزّنة غلط ← invoice_totals_invalid مش invalid_state', async () => {
    const f = (await createCard('+12025550305')).family.id;
    const { id } = await invoice(f);
    const r = await req('POST', '/billing/payments', 'admin', pay(f, [{ invoice_id: id, amount: 100 }]), { DB: malformedRead({ total: 1000.5 }) });
    const e = errorOf(r);
    expect(r.status).toBe(409);
    expect(e.reason).toBe('invoice_totals_invalid');
    expect(e.message).toBe(REASON_TEXT.invoice_totals_invalid);
  }, 60000);

  it('مبلغ أكبر من المتبقي ← amount_exceeds_due بنص واحد (مفيش «المستحق») ومعاه المتبقي', async () => {
    const f = (await createCard('+12025550306')).family.id;
    const { id } = await invoice(f);
    const ref = (await env.DB.prepare('SELECT reference FROM invoices WHERE id=?1').bind(id).first<{ reference: string | null }>())?.reference ?? undefined;
    const r = await req('POST', '/billing/payments', 'admin', pay(f, [{ invoice_id: id, amount: 1500 }]));
    const e = errorOf(r);
    expect(r.status).toBe(409);
    expect(e.reason).toBe('amount_exceeds_due');
    // نص واحد للكود: اللي في القاموس العام واللي بيتبعت للعميل بنفس الصياغة، والمبلغ جاي من الحساب.
    expect(REASON_TEXT.amount_exceeds_due).not.toContain('المستحق');
    expect(e.message).toBe(reasonText('amount_exceeds_due', { left: moneyText(1000, 'USD'), ...(ref ? { ref } : {}) }));
    expect(e.message).toContain(moneyText(1000, 'USD'));
  }, 60000);

  // ٨ ديسمبر ٢٠٢٦ (قرار المالك): `invalid_state` كان بيغطي الحالتين دول — بقى لكل واحدة سببها.
  it('فاتورة ملغاة ← invoice_void (مش invalid_state) ونصها بيقول إنها ملغاة', async () => {
    const f = (await createCard('+12025550307')).family.id;
    // الفيكستشر بيكتب الصف بالإيد ويحوّله لـvoid بـSQL: مسار الإلغاء الحقيقي بيعدي على «ارجع لمسودة» (test/billing-invoice-void-option-a.test.ts)،
    // ونفس اللي بيعمله test/billing-requests-hardening.test.ts في حالة 05.
    const id = ulid();
    await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(id, f, late).run();
    await env.DB.prepare("UPDATE invoices SET status='void' WHERE id=?1").bind(id).run();
    const r = await req('POST', '/billing/payments', 'admin', pay(f, [{ invoice_id: id, amount: 100 }]));
    const e = errorOf(r);
    expect(r.status).toBe(409);
    expect(e.reason).toBe('invoice_void');
    expect(e.reason).not.toBe('invalid_state');
    expect(e.message).toBe(reasonText('invoice_void', {}));
    expect(e.message).toContain('ملغاة');
  }, 60000);

  it('فاتورة اتسددت بالكامل ← invoice_fully_paid وبيقول إن المتبقي صفر', async () => {
    const f = (await createCard('+12025550308')).family.id;
    const { id } = await invoice(f);
    expect((await req('POST', '/billing/payments', 'admin', pay(f, [{ invoice_id: id, amount: 1000 }]))).status).toBe(200);
    const ref = (await env.DB.prepare('SELECT reference FROM invoices WHERE id=?1').bind(id).first<{ reference: string | null }>())?.reference ?? undefined;
    const r = await req('POST', '/billing/payments', 'admin', pay(f, [{ invoice_id: id, amount: 100 }]));
    const e = errorOf(r);
    expect(r.status).toBe(409);
    expect(e.reason).toBe('invoice_fully_paid');
    expect(e.reason).not.toBe('invalid_state');
    expect(e.message).toBe(reasonText('invoice_fully_paid', { left: moneyText(0, 'USD'), closed: 'paid', ...(ref ? { ref } : {}) }));
    expect(e.message).toContain('مسددة بالكامل');
  }, 60000);
});

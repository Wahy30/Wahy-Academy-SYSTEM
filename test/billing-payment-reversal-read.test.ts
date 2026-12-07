// QA المحاسب (7 ديسمبر 2026): عكس الدفعة كان بيتكتب في الداتا ومفيش مسار يقراه بالمعرّف،
// وكان مش ظاهر لا في تاب «القيود» على الفاتورة ولا في سجل التغييرات.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '../src/contracts/types';
import { active, invoice, late } from './support/accounting-review-2';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment', 'payment_reversal'); });

const Z = '01HZZZZZZZZZZZZZZZZZZZZZZZ';
const acc = 'accountant' as Role;
let phone = 0;

/** دفعة مسددة بالكامل على فاتورة مُدارة، وبتتعكس من المالك (مسجّلها الإدارة — t21 بيمنع اللي سجّل يعكس). */
async function reversed(mode: 'cash_correction' | 'to_credit' = 'to_credit') {
  const { f, id } = await invoice((await createCard('+12025550' + String(300 + phone++))).family.id);
  const pay = await req('POST', '/billing/payments', 'admin', { family_id: f, amount: 1000, currency: 'USD', paid_at: late, idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: id, amount: 1000 }] });
  expect(pay.status).toBe(200);
  const rev = await req('POST', '/billing/payment-reversals', 'owner', { payment_id: pay.json.payment_id, currency: 'USD', mode, reason_code: 'correction', reversal_reason: 'سبب مكتوب للاختبار', idempotency_key: crypto.randomUUID() });
  expect(rev.status).toBe(200);
  return { invoiceId: id, paymentId: pay.json.payment_id as string, reversalId: rev.json.payment_reversal_id as string, lotId: rev.json.credit_lot_id as string | null };
}

describe('GET /billing/payment-reversals/:id', () => {
  it.each(['sales', 'marketing', 'coordinator', 'teacher'] as const)('%s cannot read a reversal', async (role) => {
    const r = await reversed();
    expect((await req('GET', `/billing/payment-reversals/${r.reversalId}`, role)).status).toBe(403);
  });

  it('owner, admin and the accountant read the same reversal with its amounts and allocations', async () => {
    const r = await reversed();
    const owner = await req('GET', `/billing/payment-reversals/${r.reversalId}`, 'owner');
    expect(owner.status).toBe(200);
    expect(owner.json).toMatchObject({ payment_reversal_id: r.reversalId, payment_id: r.paymentId, mode: 'to_credit', reason_code: 'correction', reversal_reason: 'سبب مكتوب للاختبار', amount: 1000, currency: 'USD', credit_lot_id: r.lotId });
    expect(owner.json.journal_id).toBeTruthy();
    expect(owner.json.allocations).toEqual([expect.objectContaining({ amount: 1000, currency: 'USD' })]);
    // نفس الجسم للمالك والإدارة والمحاسب — مفيش نسخة مختصرة لدور.
    expect((await req('GET', `/billing/payment-reversals/${r.reversalId}`, 'admin')).json).toEqual(owner.json);
    expect((await req('GET', `/billing/payment-reversals/${r.reversalId}`, acc)).json).toEqual(owner.json);
  });

  it('refuses a bad id and an unknown one, and refuses extra query fields', async () => {
    expect((await req('GET', '/billing/payment-reversals/not-an-id', 'owner')).status).toBe(400);
    expect((await req('GET', `/billing/payment-reversals/${Z}`, 'owner')).status).toBe(409);
    const r = await reversed();
    expect((await req('GET', `/billing/payment-reversals/${r.reversalId}?x=1`, 'owner')).status).toBe(400);
  });

  it('the invoice ledger tab shows the reversal entry next to the payment it undid', async () => {
    const r = await reversed('cash_correction');
    const led = await req('GET', `/billing/invoices/${r.invoiceId}/ledger`, 'owner');
    expect(led.status).toBe(200);
    const types = led.json.entries.map((e: { source_type: string }) => e.source_type);
    expect(types).toContain('payment');
    expect(types).toContain('payment_reversal');
    expect(led.json.entries.find((e: { source_type: string }) => e.source_type === 'payment_reversal')).toMatchObject({ currency: 'USD', amount: 1000, status: 'posted' });
    // المحاسب بيقرا نفس التاب (billing.readLedger) وبيشوف نفس القيد العكسي.
    expect((await req('GET', `/billing/invoices/${r.invoiceId}/ledger`, acc)).json).toEqual(led.json);
  });

  it('the change log shows the reversal with its mode, amount and written reason', async () => {
    const r = await reversed();
    const log = await req('GET', '/billing/ledger/audit?limit=100', 'owner');
    expect(log.status).toBe(200);
    const ev = log.json.events.find((e: { entity: string; action: string; after?: Record<string, unknown> }) => e.entity === 'payment_reversals' && e.action === 'create' && e.after?.payment_id === r.paymentId);
    expect(ev).toBeTruthy();
    expect(ev.after).toMatchObject({ amount: 1000, currency: 'USD', mode: 'to_credit' });
    // «إيه اللي حصل» لازم تقول السبب الحقيقي، مش «سبب تاني».
    expect(ev.reason).toBe('correction');
  });
});

// 7 ديسمبر 2026 (ميوس): اتأكد إن الخمسة كلهم شغالين على الـAPI مش اتنين بس.
describe('أكواد سبب العكس الخمسة على الـAPI', () => {
  const codes = ['correction', 'duplicate_payment', 'recording_error', 'reallocate', 'other'] as const;
  async function paid() {
    const { f, id } = await invoice((await createCard('+12025550' + String(500 + phone++))).family.id);
    const pay = await req('POST', '/billing/payments', 'admin', { family_id: f, amount: 1000, currency: 'USD', paid_at: late, idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: id, amount: 1000 }] });
    expect(pay.status).toBe(200);
    return pay.json.payment_id as string;
  }
  const body = (payment_id: string, reason_code: string) => ({ payment_id, currency: 'USD', mode: 'cash_correction', reason_code, reversal_reason: 'سبب مكتوب للاختبار', idempotency_key: crypto.randomUUID() });
  it.each(codes)('يقبل %s ويحفظه زي ما هو', async (code) => {
    const rev = await req('POST', '/billing/payment-reversals', 'owner', body(await paid(), code));
    expect(rev.status).toBe(200);
    const read = await req('GET', `/billing/payment-reversals/${rev.json.payment_reversal_id}`, 'owner');
    expect(read.status).toBe(200);
    expect(read.json.reason_code).toBe(code);
  });
  it('كود بره القايمة: رسالة بتسمّي الخانة والقيم المسموحة، ومفيش عكس اتسجل', async () => {
    const bad = await req('POST', '/billing/payment-reversals', 'owner', body(await paid(), 'typo_reason'));
    expect(bad.status).toBe(400);
    expect(bad.json.error).toMatchObject({ code: 'validation', reason: 'field_invalid_format', field: 'reason_code' });
    expect(bad.json.error.message).toContain('reason_code');
    for (const code of codes) expect(bad.json.error.message).toContain(code);
  });
});

// 7 ديسمبر 2026 (ميوس): علم reversed في قايمة الدفعات نفسها — قبل كده كان بيبان بس من /allocations.
describe('قايمة الدفعات بترجّع علم reversed', () => {
  it('دفعة اتعكست = reversed:true، ودفعة عادية = reversed:false', async () => {
    const r = await reversed();
    const inv = await invoice((await createCard('+12025550' + String(600 + phone++))).family.id);
    const plainPay = await req('POST', '/billing/payments', 'admin', { family_id: inv.f, amount: 100, currency: 'USD', paid_at: late, idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: inv.id, amount: 100 }] });
    expect(plainPay.status).toBe(200);
    const list = await req('GET', '/billing/payments?limit=100', 'admin');
    expect(list.status).toBe(200);
    const rows = list.json.rows as { id: string; reversed: { reversed: boolean; reversal_mode: string | null; reversal_date: string | null; reversal_amount: number | null }; deferred: unknown; unallocated: boolean }[];
    // 7 ديسمبر 2026 (ملف المطابقة): reversed بقى كائن بتاريخ ومبلغ وmode — boolean لوحده مبيشرحش رقم.
    expect(rows.find((x) => x.id === r.paymentId)?.reversed).toMatchObject({ reversed: true, reversal_mode: 'to_credit', reversal_amount: 1000 });
    expect(rows.find((x) => x.id === r.paymentId)?.reversed.reversal_date).toBeTruthy();
    expect(rows.find((x) => x.id === (plainPay.json.payment_id as string))?.reversed).toMatchObject({ reversed: false, reversal_mode: null, reversal_date: null, reversal_amount: null });
    expect(rows.every((x) => typeof x.reversed === 'object' && x.reversed !== null)).toBe(true);
    expect(rows.every((x) => typeof x.unallocated === 'boolean' && x.deferred === null)).toBe(true);
  });
});

// AC5 (ملف مطابقة الدفعات، 7 ديسمبر 2026): دفعة 00:30 القاهرة يوم 1 ديسمبر لازم تقع في ديسمبر مش نوفمبر.
describe('فلتر تاريخ القبض على قايمة الدفعات', () => {
  it('الحد الشهري بتوقيت القاهرة، والعدد بيرجع مع الصفحة', async () => {
    const inv = await invoice((await createCard('+12025550' + String(800 + phone++))).family.id);
    const pay = await req('POST', '/billing/payments', 'admin', { family_id: inv.f, amount: 100, currency: 'USD', paid_at: '2026-11-30T22:30:00.000Z', idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: inv.id, amount: 100 }] });
    expect(pay.status).toBe(200);
    const id = pay.json.payment_id as string;
    const dec = await req('GET', '/billing/payments?from=2026-12-01&to=2026-12-31&limit=100', 'admin');
    expect(dec.status).toBe(200);
    expect((dec.json.rows as { id: string }[]).some((r) => r.id === id)).toBe(true);
    expect(dec.json.total).toBeGreaterThanOrEqual(1);
    const nov = await req('GET', '/billing/payments?from=2026-11-01&to=2026-11-30&limit=100', 'admin');
    expect(nov.status).toBe(200);
    expect((nov.json.rows as { id: string }[]).some((r) => r.id === id)).toBe(false);
  });
  it('فلتر التاريخ للدفعات بس، والتواريخ الغلط بتترفض باسم الحقل', async () => {
    expect((await req('GET', '/billing/invoices?from=2026-12-01', 'admin')).json.error).toMatchObject({ reason: 'filter_unsupported', field: 'from' });
    expect((await req('GET', '/billing/payments?from=2026-13-01', 'admin')).json.error).toMatchObject({ reason: 'field_invalid_format', field: 'from' });
    expect((await req('GET', '/billing/payments?from=2026-12-31&to=2026-12-01', 'admin')).json.error).toMatchObject({ reason: 'field_invalid_format', field: 'from' });
  });
});

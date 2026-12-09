// 9 ديسمبر 2026 (قرار الأب): إعلان الراوت لازم يوصف الحارس الحقيقي.
// (أ) المحاسب يقرا الإشعار الدائن اللي بيأكده. (ب) اعتماد/دفع/إبطال المصروف على بوابة E (مالك/أدمن)،
// وتعديل/إلغاء **المسودة** على بوابة ED (قرار ٩ ديسمبر ٢٠٢٦، خلية ٧).
// (ج) إعلانات: anonymize → billing.staffAnonymize · ledger/health → billing.ledgerHealth · اعتماد/رفض طلب الدفع → billing.paymentRequestApprove.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { active, invoice, late, run } from './support/accounting-review-2';
import { createCard, nextPhone, req, resetFamilies } from './support/families-harness';
import { PERMISSIONS, ROLE_GRANTS } from '../src/contracts/permissions';
import { def } from '../src/modules/billing/module';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment', 'credit_note'); });
beforeEach(async () => { await run("DELETE FROM settings WHERE key='finance.refunds_enabled'"); });
const MISSING = '01HZZZZZZZZZZZZZZZZZZZZZZZ';

async function draftNote() {
  const { f, id } = await invoice((await createCard(nextPhone())).family.id);
  const pay = await req('POST', '/billing/payments', 'admin', { family_id: f, amount: 1000, currency: 'USD', paid_at: late, idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: id, amount: 1000 }] });
  expect(pay.status).toBe(200);
  const note = await req('POST', '/billing/credit-notes', 'admin', { invoice_id: id, amount: 300, currency: 'USD', reason_code: 'service_cancelled', idempotency_key: crypto.randomUUID() });
  expect(note.status, JSON.stringify(note.json)).toBe(200);
  return note.json.credit_note_id as string;
}

describe('(أ) المحاسب يقرا الإشعار الدائن', () => {
  it('المحاسب يقرا إشعار موجود → 200', async () => {
    const noteId = await draftNote();
    const r = await req('GET', `/billing/credit-notes/${noteId}`, 'accountant');
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json).toMatchObject({ id: noteId, amount: 300 });
  });
  it('إشعار مش موجود للمحاسب → 409 برسالة مفهومة (مش 403)', async () => {
    const r = await req('GET', `/billing/credit-notes/${MISSING}`, 'accountant');
    expect(r.status).toBe(409);
    expect(r.json.error).toMatchObject({ code: 'conflict', reason: 'invalid_state' });
  });
  it('المدرس والتسويق لسه ممنوعين → 403', async () => {
    for (const role of ['teacher', 'marketing'] as const)
      expect((await req('GET', `/billing/credit-notes/${MISSING}`, role)).status).toBe(403);
  });
});

describe('(ب) حركة المصروف المرحّل مالك/أدمن بس — وتعديل/إلغاء المسودة على ED', () => {
  it.each([
    ['POST', `/billing/expenses/${MISSING}/confirm`],
    ['POST', `/billing/expenses/${MISSING}/payments`],
    ['POST', `/billing/expenses/${MISSING}/void`],
  ] as const)('المحاسب ممنوع: %s %s → 403', async (m, p) => {
    expect((await req(m, p, 'accountant', {})).status).toBe(403);
  });
  // قرار ٩ ديسمبر ٢٠٢٦: المسارين دول بقوا بوابة ED، فالمحاسب بيعدّي البوابة ويوصل لفحص الصف (404 مش 403).
  // الفصل الحقيقي بقى في الخدمة: مسودة → 200، مرحّل → 409 (تعديل) / 403 (إلغاء). مغطّى في finance-routes-expense.test.ts.
  it.each([
    ['PATCH', `/billing/expenses/${MISSING}`],
    ['POST', `/billing/expenses/${MISSING}/cancel`],
  ] as const)('المحاسب بيدخل بوابة ED: %s %s → 400/404 (مش 403)', async (m, p) => {
    expect([400, 404]).toContain((await req(m, p, 'accountant', {})).status);
  });
  it.each([
    ['PATCH', `/billing/expenses/${MISSING}`],
    ['POST', `/billing/expenses/${MISSING}/cancel`],
  ] as const)('والتسويق والمدرس لسه ممنوعين: %s %s → 403', async (m, p) => {
    for (const role of ['marketing', 'teacher'] as const)
      expect((await req(m, p, role, {})).status, role).toBe(403);
  });
  it('المالك بيدخل البوابة (مصروف مش موجود → 404/409 مش 403)', async () => {
    const r = await req('POST', `/billing/expenses/${MISSING}/confirm`, 'owner', {});
    expect([400, 404, 409]).toContain(r.status);
  });
});

describe('(ج) الإعلان يوصف الحارس بالحرف — صلاحيات صريحة', () => {
  it('anonymize: المحاسب والإدارة والمدرس 403، والمالك بيدخل البوابة', async () => {
    for (const role of ['accountant', 'admin', 'teacher'] as const)
      expect((await req('POST', `/billing/staff-members/${MISSING}/anonymize`, role, { reason: 'other' })).status, role).toBe(403);
    expect([400, 404, 409]).toContain((await req('POST', `/billing/staff-members/${MISSING}/anonymize`, 'owner', { reason: 'other' })).status);
  });
  it('ledger/health: المحاسب 403، والمالك والأدمن 200', async () => {
    expect((await req('GET', '/billing/ledger/health', 'accountant')).status).toBe(403);
    for (const role of ['owner', 'admin'] as const)
      expect((await req('GET', '/billing/ledger/health', role)).status, role).toBe(200);
  });
  it('اعتماد/رفض طلب الدفع: المحاسب والمدرس 403، والمالك بيدخل البوابة', async () => {
    for (const role of ['accountant', 'teacher'] as const)
      expect((await req('POST', `/billing/payment-requests/${MISSING}/confirm`, role, { decision: 'confirm' })).status, role).toBe(403);
    expect([400, 404, 409]).toContain((await req('POST', `/billing/payment-requests/${MISSING}/confirm`, 'owner', { decision: 'confirm' })).status);
  });
  it('الصلاحية الجديدة معرّفة للمالك والأدمن بس', () => {
    expect(PERMISSIONS).toContain('billing.paymentRequestApprove');
    expect(ROLE_GRANTS.owner['billing.paymentRequestApprove']).toBe('all');
    expect(ROLE_GRANTS.admin['billing.paymentRequestApprove']).toBe('all');
    expect(ROLE_GRANTS.accountant['billing.paymentRequestApprove']).toBeUndefined();
    expect(ROLE_GRANTS.sales['billing.paymentRequestApprove']).toBeUndefined();
  });
});

describe('(ج-٢) الصلاحيتان الصريحتان: الإعلان = الحارس', () => {
  const route = (m: string, p: string) => def.routes.find((r) => r.method === m && r.path === p);
  it('الراوتين بيعلنوا صلاحيتهم الصريحة، مش billing.recordPayment', () => {
    expect(route('POST', '/billing/staff-members/:id/anonymize')?.permission).toBe('billing.staffAnonymize');
    expect(route('GET', '/billing/ledger/health')?.permission).toBe('billing.ledgerHealth');
  });
  it('billing.staffAnonymize للمالك بس، وbilling.ledgerHealth للمالك والإدارة', () => {
    for (const p of ['billing.staffAnonymize', 'billing.ledgerHealth']) expect(PERMISSIONS).toContain(p);
    expect(ROLE_GRANTS.owner['billing.staffAnonymize']).toBe('all');
    expect(ROLE_GRANTS.owner['billing.ledgerHealth']).toBe('all');
    expect(ROLE_GRANTS.admin['billing.staffAnonymize']).toBeUndefined();
    expect(ROLE_GRANTS.admin['billing.ledgerHealth']).toBe('all');
    for (const role of ['accountant', 'sales', 'teacher', 'coordinator', 'marketing'] as const) {
      expect(ROLE_GRANTS[role]['billing.staffAnonymize'], role).toBeUndefined();
      expect(ROLE_GRANTS[role]['billing.ledgerHealth'], role).toBeUndefined();
    }
  });
});

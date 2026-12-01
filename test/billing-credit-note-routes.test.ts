// Ahmed 1 Dec 2026 (QA-I15 option A): credit note routes and a refund from the note's credit, end to end over HTTP.
// Fictional data and local D1 only.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { active, env, invoice, late, refundGate, run } from './support/accounting-review-2';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment', 'credit_note', 'refund'); });
beforeEach(async () => { await run("DELETE FROM settings WHERE key='finance.refunds_enabled'"); });
const Z = '01HZZZZZZZZZZZZZZZZZZZZZZZ';

describe('credit note routes', () => {
  it.each(['sales', 'marketing', 'coordinator', 'teacher'] as const)('%s cannot open any credit note route', async (role) => {
    for (const [m, p] of [['GET', `/billing/invoices/${Z}/credit`], ['POST', '/billing/credit-notes'], ['POST', `/billing/credit-notes/${Z}/confirm`], ['POST', `/billing/credit-notes/${Z}/cancel`], ['GET', `/billing/families/${Z}/credit?currency=USD`]] as const)
      expect((await req(m, p, role, m === 'POST' ? {} : undefined)).status, `${role} ${m} ${p}`).toBe(403);
  });
  it('rejects unknown invoice, bad currency and extra body fields', async () => {
    expect((await req('GET', `/billing/invoices/${Z}/credit`, 'owner')).status).toBe(404);
    expect((await req('GET', `/billing/families/${Z}/credit?currency=EUR`, 'owner')).status).toBe(400);
    expect((await req('POST', `/billing/credit-notes/${Z}/confirm`, 'owner', { extra: 1 })).status).toBe(400);
  });
  it('QA-I15: paid confirmed invoice → credit note (two people) → credit lot → linked refund (two people)', async () => {
    const { f, id } = await invoice((await createCard('+12025550151')).family.id);
    const pay = await req('POST', '/billing/payments', 'admin', { family_id: f, amount: 1000, currency: 'USD', paid_at: late, idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: id, amount: 1000 }] });
    expect(pay.status).toBe(200);
    const paymentId = pay.json.payment_id as string;
    const before = await req('GET', `/billing/invoices/${id}/credit`, 'admin');
    expect(before.status).toBe(200);
    expect(before.json).toMatchObject({ invoice: { id, managed: true, total: 1000, settled: 1000, status: 'paid' }, credited: 0, creditable: 1000, notes: [], reasons: ['correction', 'service_cancelled', 'other'] });
    // A cash refund without the credit lot names the cause.
    await refundGate();
    const allocation = (await env.DB.prepare('SELECT id FROM payment_allocations WHERE payment_id=?1').bind(paymentId).first<{ id: string }>())!.id;
    const facts = { payment_id: paymentId, amount: 300, currency: 'USD', reason_code: 'service_cancelled', allocations: [{ allocation_id: allocation, amount: 300 }], requester_user_id: 'u_admin' };
    const blocked = await req('POST', '/billing/refund-approvals', 'owner', { ...facts, idempotency_key: crypto.randomUUID() });
    expect(blocked.status).toBe(409); expect(blocked.json.error.message).toBe('refund blocked: confirmed invoice needs a credit note first');
    // Credit note: admin drafts, the same admin cannot confirm, the owner confirms.
    const note = await req('POST', '/billing/credit-notes', 'admin', { invoice_id: id, amount: 300, currency: 'USD', reason_code: 'service_cancelled', idempotency_key: crypto.randomUUID() });
    expect(note.status).toBe(200);
    const noteId = note.json.credit_note_id as string;
    expect((await req('POST', `/billing/credit-notes/${noteId}/confirm`, 'admin', {})).status).toBe(403);
    const confirmed = await req('POST', `/billing/credit-notes/${noteId}/confirm`, 'owner', {});
    expect(confirmed.status).toBe(200); expect(confirmed.json).toMatchObject({ credit_note_id: noteId, debt_reduction: 0, credit_amount: 300 });
    expect((await req('GET', `/billing/invoices/${id}/credit`, 'admin')).json).toMatchObject({ credited: 300, creditable: 700, notes: [{ id: noteId, status: 'confirmed', credit_amount: 300 }] });
    const credit = await req('GET', `/billing/families/${f}/credit?currency=USD`, 'owner');
    expect(credit.status).toBe(200); expect(credit.json).toMatchObject({ balance: 300, lots: [{ source_type: 'credit_note', source_id: noteId, invoice_id: id, balance: 300 }] });
    // Linked refund from that lot: owner approves for admin, admin records with the same one-time code.
    const key = crypto.randomUUID(), lot = credit.json.lots[0].id as string;
    const approval = await req('POST', '/billing/refund-approvals', 'owner', { ...facts, idempotency_key: key, credit_lot_id: lot });
    expect(approval.status).toBe(200);
    const refund = await req('POST', '/billing/refunds', 'admin', { approval_id: approval.json.approval_id, idempotency_key: key });
    expect(refund.status).toBe(200);
    expect((await req('GET', `/billing/families/${f}/credit?currency=USD`, 'owner')).json.balance).toBe(0);
  });
  it('a draft note can be cancelled, and cancel replays', async () => {
    const { id } = await invoice((await createCard('+12025550152')).family.id);
    const note = await req('POST', '/billing/credit-notes', 'admin', { invoice_id: id, amount: 100, currency: 'USD', reason_code: 'correction', idempotency_key: crypto.randomUUID() });
    expect(note.status).toBe(200);
    for (let i = 0; i < 2; i++) expect((await req('POST', `/billing/credit-notes/${note.json.credit_note_id}/cancel`, 'owner', {})).status).toBe(200);
    expect((await req('GET', `/billing/invoices/${id}/credit`, 'owner')).json.notes).toEqual([expect.objectContaining({ status: 'cancelled' })]);
  });
});

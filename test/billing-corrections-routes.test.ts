// Ahmed 29 Nov 2026: overdue, reversal and refund screens. Route adapters only; the services keep their own tests.
// Fictional data and local D1 only.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { active, env, invoice, refundGate, run } from './support/accounting-review-2';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment'); });
beforeEach(async () => { await run("DELETE FROM settings WHERE key='finance.refunds_enabled'"); });

describe('finance correction routes', () => {
  it.each(['sales', 'marketing', 'coordinator', 'teacher'] as const)('%s cannot open any correction route', async (role) => {
    for (const [m, p] of [['GET', '/billing/overdue?currency=USD'], ['POST', '/billing/overdue/emit'], ['GET', '/billing/payments/01HZZZZZZZZZZZZZZZZZZZZZZZ/allocations'], ['POST', '/billing/payment-reversals'], ['GET', '/billing/refund-setup'], ['POST', '/billing/refund-approvals'], ['POST', '/billing/refunds']] as const)
      expect((await req(m, p, role, m === 'POST' ? {} : undefined)).status, `${role} ${m} ${p}`).toBe(403);
  });
  it('lists an overdue invoice with its balance, then marks it once', async () => {
    const { id, f } = await invoice((await createCard('+12025550141')).family.id);
    const list = await req('GET', '/billing/overdue?currency=USD', 'admin');
    expect(list.status).toBe(200);
    expect(list.json.invoices.filter((i: { id: string }) => i.id === id)).toEqual([expect.objectContaining({ id, family_id: f, total: 1000, allocated: 0, balance: 1000, marked: false, currency: 'USD' })]);
    expect(list.json.grace_days).toBe(7);
    const emit = await req('POST', '/billing/overdue/emit', 'admin', { currency: 'USD' });
    expect(emit.status).toBe(200); expect(emit.json.event_ids.length).toBeGreaterThanOrEqual(1);
    expect((await req('GET', '/billing/overdue?currency=USD', 'admin')).json.invoices.find((i: { id: string }) => i.id === id).marked).toBe(true);
    expect((await req('POST', '/billing/overdue/emit', 'admin', { currency: 'USD' })).json.event_ids).toHaveLength(0);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE name='invoice.overdue' AND json_extract(payload_json,'$.invoiceId')=?1").bind(id).first('n')).toBe(1);
  });
  it('rejects a bad currency or extra fields', async () => {
    expect((await req('GET', '/billing/overdue?currency=EUR', 'admin')).status).toBe(400);
    expect((await req('GET', '/billing/overdue', 'admin')).status).toBe(400);
    expect((await req('POST', '/billing/overdue/emit', 'admin', { currency: 'USD', extra: 1 })).status).toBe(400);
  });
  it('payment allocations: unknown payment is 404', async () => {
    expect((await req('GET', '/billing/payments/01HZZZZZZZZZZZZZZZZZZZZZZZ/allocations', 'owner')).status).toBe(404);
  });
  it('refund setup lists the other owner/admin and whether refunds are switched on', async () => {
    const off = await req('GET', '/billing/refund-setup', 'admin');
    expect(off.status).toBe(200);
    expect(off.json.enabled).toBe(false);
    expect(off.json.requesters.map((u: { id: string }) => u.id)).toContain('u_owner');
    expect(off.json.requesters.map((u: { id: string }) => u.id)).not.toContain('u_admin');
    await refundGate();
    expect((await req('GET', '/billing/refund-setup', 'admin')).json.enabled).toBe(true);
  });
  it('a refund approval for oneself is refused', async () => {
    await refundGate();
    const r = await req('POST', '/billing/refund-approvals', 'admin', { payment_id: '01HZZZZZZZZZZZZZZZZZZZZZZZ', amount: 100, currency: 'USD', reason_code: 'other', allocations: [{ allocation_id: '01HZZZZZZZZZZZZZZZZZZZZZZY', amount: 100 }], idempotency_key: crypto.randomUUID(), requester_user_id: 'u_admin' });
    expect(r.status).toBe(403);
  });
});

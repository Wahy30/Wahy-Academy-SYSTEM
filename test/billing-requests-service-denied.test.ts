// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it. Decided by delegation (revocable). Fictional fixtures only.
// Service tokens never create payment requests; only a human owner or admin session can.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { TxImpl } from '../src/worker/tx';
import { authorize } from '../src/worker/rbac';
import { def } from '../src/modules/billing/module';
import { createRequest } from '../src/modules/billing/requests';
import type { Ctx } from '../src/modules/billing/service';
import { createCard, resetFamilies } from './support/families-harness';
const at = '2026-01-15T12:00:00.000Z', now = new Date(at);
const token: Principal = { kind: 'service', tokenId: 'fake_billing', scopes: ['billing.recordPayment'] };
beforeEach(resetFamilies);
describe('payment request creation by a service token', () => {
  it('is forbidden and writes nothing, even for a valid body', async () => {
    const f = (await createCard('+12125550931')).family.id;
    const c: Ctx = { db: env.DB, now, auth: authorize(token, 'billing.recordPayment')!, tx: new TxImpl({ db: env.DB, module: def, actor: `service:${(token as { tokenId: string }).tokenId}`, now: () => now }) };
    const before = (await env.DB.prepare('SELECT COUNT(*) AS n FROM payment_requests').first<{ n: number }>())!.n;
    await expect(createRequest(c, { family_id: f, amount: 100, currency: 'USD', paid_at: at, idempotency_key: '00000000-0000-4000-8000-000000000777', allocations: [] })).rejects.toMatchObject({ code: 'forbidden' });
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM payment_requests').first<{ n: number }>())!.n).toBe(before);
  });
});

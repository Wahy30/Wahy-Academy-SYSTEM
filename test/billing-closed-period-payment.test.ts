// قرار أحمد 4 Dec 2026: أي كتابة بتاريخ جوّه شهر مقفول = period_locked بالنص العربي المعتمد، قبل أي شرط تاني.
// (QA: تسجيل دفعة في شهر مقفول رجّع نص إنجليزي «no eligible next open period within review limit».) بيانات وهمية.
import { beforeEach, describe, expect, it } from 'vitest';
import { cairoToday } from '../src/shared/time';
import { createCard, resetFamilies } from './support/families-harness';
import { closeMonth, http, ok, setSource, uuid } from './support/finance-routes';
import { active, invoice } from './support/accounting-review-2';

beforeEach(async () => {
  await resetFamilies();
  await active('invoice', 'payment');
});
const reason = async (r: Response) => ((await r.json()) as { error: { reason?: string } }).error.reason;

describe('كتابة بتاريخ جوّه شهر مقفول', () => {
  it('تسجيل دفعة بتاريخ الشهر المقفول ← 409 period_locked', async () => {
    const { f, id } = await invoice((await createCard('+12025550191')).family.id);
    await closeMonth(); // الشهر الحالي (القاهرة) مقفول
    const r = await http('POST', '/billing/payments', { role: 'admin', body: { family_id: f, amount: 1000, currency: 'USD', paid_at: new Date().toISOString(), idempotency_key: uuid(), txn_ref: null, allocations: [{ invoice_id: id, amount: 1000 }] } });
    expect(r.status).toBe(409);
    expect(await reason(r)).toBe('period_locked');
  });
});

// قرار أحمد 4 Dec 2026: أي كتابة بتاريخ جوّه شهر مقفول = period_locked بالنص العربي المعتمد، قبل أي شرط تاني.
// (QA: تسجيل دفعة في شهر مقفول رجّع نص إنجليزي «no eligible next open period within review limit».) بيانات وهمية.
import { beforeEach, describe, expect, it } from 'vitest';
import { cairoToday } from '../src/shared/time';
import { createCard, resetFamilies } from './support/families-harness';
import { closeMonth, http, ok, setSource, uuid } from './support/finance-routes';
import { active } from './support/accounting-review-2';

beforeEach(async () => {
  await resetFamilies();
  await active('invoice', 'payment');
});
const reason = async (r: Response) => ((await r.json()) as { error: { reason?: string } }).error.reason;

describe('تأكيد مصروف بتاريخ جوّه شهر مقفول', () => {
  it('تأكيد مصروف بتاريخ الشهر المقفول ← 409 period_locked', async () => {
    await setSource('expense', true);
    const today = cairoToday(new Date());
    const facts = { category_code: 'software', currency: 'USD', amount: 1000, expense_date: today, payee_label: 'software_provider', description: 'software_subscription', receipt_ref: null };
    const cr = await http('POST', '/billing/expenses', { role: 'admin', body: { expense: facts, idempotency_key: uuid() } });
    const created = await ok<{ expense_id: string }>(cr);
    await closeMonth();
    const r = await http('POST', '/billing/expenses/' + created.expense_id + '/confirm', { role: 'owner', body: { expense_id: created.expense_id, expected_version: 1, deferral_reason: null } });
    expect(r.status).toBe(409);
    expect(await reason(r)).toBe('period_locked');
  });
});

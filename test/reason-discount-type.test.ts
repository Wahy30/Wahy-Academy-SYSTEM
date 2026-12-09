// ٩ ديسمبر ٢٠٢٦ (قرار الأب): كود واحد بمعنى واحد.
// discount_over_cap معناه «الخصم فوق السقف» ونصه بيتبني بالبارامترات (used/cap)،
// ونوع خصم مش معروف (invoice-drafts.ts:47) بقى له كوده discount_type_unknown بنصه.
import { expect, it } from 'vitest';
import { normalizeDraft } from '../src/modules/billing/invoice-drafts';
import { REASON_TEXT } from '../src/shared/reason-text';
import { ulid } from '../src/shared/ulid';

const line = () => ({ subscription_id: ulid(), currency: 'USD', amount: 1000, discount: { mode: 'amount', value: 0 } });
const body = (discount: unknown) => ({
  family_id: ulid(), period_start: '2026-01-01', period_end: '2026-02-01', due_date: '2026-01-15', currency: 'USD', discount, lines: [line()],
});

it('نوع خصم مش معروف ← discount_type_unknown (مش discount_over_cap)', () => {
  expect(() => normalizeDraft(body({ mode: 'card', value: 1 }), 2000)).toThrow(expect.objectContaining({ reasonCode: 'discount_type_unknown' }));
});

it('الخصم فوق السقف لسه discount_over_cap بنصه بالبارامترات', () => {
  expect(() => normalizeDraft(body({ mode: 'amount', value: 300 }), 2000)).toThrow(expect.objectContaining({ reasonCode: 'discount_over_cap' }));
});

it('النصين مختلفين، وكل واحد بيوصف حالته', () => {
  expect(REASON_TEXT.discount_type_unknown).not.toBe(REASON_TEXT.discount_over_cap);
});

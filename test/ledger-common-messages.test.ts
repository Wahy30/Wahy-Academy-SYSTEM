// QA 5 ديسمبر: «ترحيل قيد» كان بيرجّع invalid source reference بالإنجليزي والشاشة بتطلع alert عام من غير حقل متعلّم.
import { describe, expect, it } from 'vitest';
import { code, fields, flag, label, paymentIdFrom, ref, sourceId } from '../src/modules/billing/ledger-common';

const caught = (fn: () => unknown) => { try { fn(); } catch (e) { return e as { message?: string; reasonCode?: string; field?: string }; } throw new Error('expected a rejection'); };

describe('ledger validation speaks Arabic and names the field', () => {
  it('an unusable source reference says which number to copy and what to do', () => {
    const e = caught(() => sourceId('not-an-id'));
    expect(e.message).toMatch(/رقم السجل/);
    expect(e.reasonCode).toBe('field_invalid_format');
    expect(e.field).toBe('source_id');
  });
  it('a missing field is named with its repair step', () => {
    const e = caught(() => fields({}, ['amount', 'account_id']));
    expect(e.message).toContain('amount');
    expect(e.reasonCode).toBe('field_required');
  });
  it('the rest of the ledger validators never answer in English', () => {
    for (const fn of [() => code('BAD CODE'), () => ref('nope'), () => label(' '), () => flag('yes')]) {
      expect(caught(fn).message).toMatch(/[\u0600-\u06FF]/);
    }
  });
});

// QA 5 ديسمبر: «ترحيل قيد» كان بيبعت رقم الدفعة الظاهر (PAY/2026/00100) على إنه source_id، فبيترفض قبل فحص المصدر.
describe('a displayed payment number resolves to the internal id', () => {
  const ctxWith = (row: unknown) => ({ db: { prepare: () => ({ bind: () => ({ first: async () => row }) }) } }) as never;
  const ULID = '01M92EH7ZC7RTAJE1ZBC6T36R2';
  it('keeps an internal id as it is', async () => {
    expect(await paymentIdFrom(ctxWith(null), ULID, 'source_id')).toBe(ULID);
  });
  it('maps PAY/YYYY/NNNNN to the row it names', async () => {
    expect(await paymentIdFrom(ctxWith({ id: ULID }), 'PAY/2026/00100', 'source_id')).toBe(ULID);
  });
  it('says the payment was not found instead of rejecting the format', async () => {
    const e = await paymentIdFrom(ctxWith(null), 'PAY/2026/99999', 'source_id').then(() => { throw new Error('expected a rejection'); }, (x) => x as { reasonCode?: string; field?: string });
    expect(e.reasonCode).toBe('payment_not_found');
    expect(e.field).toBe('source_id');
  });
});

import { describe, expect, it } from 'vitest';
import { generalMessageAllowed, validateFields } from '../../../../web/form';
import { creditNoteFields, reversalFields, type CreditDraft, type ReversalDraft } from '../corrections-fields';

const reversal = (patch: Partial<ReversalDraft> = {}): ReversalDraft => ({ payment_ref: 'PAY/2026/00001', written: 'اتسجلت مرتين بالغلط', sure: true, ...patch });
const reversalCheck = (patch: Partial<ReversalDraft> = {}) => validateFields(reversalFields(), reversal(patch));
const credit = (patch: Partial<CreditDraft> = {}): CreditDraft => ({ invoice_ref: 'INV/2026/00161', amount: '120.00', reason: 'correction', ...patch });
const creditCheck = (patch: Partial<CreditDraft> = {}, creditable = 50000, reasons: readonly string[] | null = ['correction', 'other']) =>
  validateFields(creditNoteFields(creditable, 'EGP', reasons), credit(patch));

describe('corrections screen fields (contract)', () => {
  it('the filled reversal is valid and allows the general message', () => {
    const result = reversalCheck();
    expect(result.errors).toEqual([]);
    expect(generalMessageAllowed(result)).toBe(true);
  });
  it('an empty or short reversal reason reports on the reason only', () => {
    for (const written of ['', 'قصير']) {
      const result = reversalCheck({ written });
      expect({ written, ids: result.errors.map(error => error.id) }).toEqual({ written, ids: ['reverse-written'] });
    }
  });
  it('the reversal reason under 8 letters names the number from the variable', () => {
    const result = reversalCheck({ written: 'غلط' });
    expect(result.errors[0].message).toContain('٨');
    expect(generalMessageAllowed(result)).toBe(false);
  });
  it('an unchecked confirmation says «علّم على «الإقرار»» and nothing else', () => {
    const result = reversalCheck({ sure: false });
    expect(result.errors.map(error => error.id)).toEqual(['reverse-sure']);
    expect(result.errors[0].message).toContain('الإقرار');
  });
  it('a missing payment number is a lookup, not a save', () => {
    const result = reversalCheck({ payment_ref: '' });
    expect(result.errors.map(error => error.id)).toEqual(['reverse-payment-id']);
    expect(result.errors[0].message).toContain('رقم الدفعة');
  });
  it('the credit note refuses bad money and an amount over the creditable balance', () => {
    for (const amount of ['مبلغ', '12,00', '0', '600.00']) {
      const result = creditCheck({ amount });
      expect({ amount, ids: result.errors.map(error => error.id) }).toEqual({ amount, ids: ['credit-amount'] });
    }
    expect(creditCheck({ amount: '600.00' }).errors[0].message).toContain('500.00 EGP');
  });
  it('the credit note refuses a reason outside the settings list', () => {
    const result = creditCheck({ reason: 'other' }, 50000, ['correction']);
    expect(result.errors.map(error => error.id)).toEqual(['credit-reason']);
  });
  it('an invalid invoice number blocks the save with the lookup message', () => {
    const result = creditCheck({ invoice_ref: '' });
    expect(result.errors.map(error => error.id)).toEqual(['credit-invoice-id']);
  });
});

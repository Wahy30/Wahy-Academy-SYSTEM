import { describe, expect, it } from 'vitest';
import { generalMessageAllowed, validateFields } from '../../../../web/form';
import { staffPayrollPayFields, type StaffPayrollPayDraft } from '../staff-payroll-fields';
import type { StaffPayrollDetail } from '../staff-payroll-client';

const detail = { outstanding: 50000, currency: 'EGP' } as unknown as StaffPayrollDetail;
const draft = (patch: Partial<StaffPayrollPayDraft> = {}): StaffPayrollPayDraft => ({ amount: '120.00', payment_date: '2026-12-09', ...patch });
const check = (patch: Partial<StaffPayrollPayDraft> = {}) => {
  const values = draft(patch);
  return validateFields(staffPayrollPayFields(detail), values);
};

describe('staff payroll pay form (contract)', () => {
  it('the filled draft is valid and allows the general message', () => {
    const result = check();
    expect(result.errors).toEqual([]);
    expect(generalMessageAllowed(result)).toBe(true);
  });
  it('each required field reports one message on itself and blocks the general one', () => {
    for (const [field, patch] of [['staff-payroll-amount', { amount: '' }], ['staff-payroll-date', { payment_date: '' }]] as const) {
      const result = check(patch);
      expect({ field, ids: result.errors.map(error => error.id) }).toEqual({ field, ids: [field] });
      expect(result.errors[0].message.length).toBeGreaterThan(0);
      expect(generalMessageAllowed(result)).toBe(false);
    }
  });
  it('refuses text, spaces, a comma and zero in the amount with one message on the amount only', () => {
    for (const amount of ['مبلغ', '12 0', '12,00', '-5', '0', '120.123']) {
      const result = check({ amount });
      expect({ amount, ids: result.errors.map(error => error.id) }).toEqual({ amount, ids: ['staff-payroll-amount'] });
      expect(result.errors[0].message).toContain('المبلغ');
    }
  });
  it('refuses an amount above the outstanding balance and names the maximum', () => {
    const result = check({ amount: '600.00' });
    expect(result.errors.map(error => error.id)).toEqual(['staff-payroll-amount']);
    expect(result.errors[0].message).toContain('500.00 EGP');
  });
});

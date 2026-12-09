import { describe, expect, it } from 'vitest';
import { generalMessageAllowed, validateFields } from '../../../../web/form';
import { adFormFields, expenseFormFields, type AdFormDraft, type ExpenseFormDraft } from '../expense-fields';
import { adReasons, descriptions, payees } from '../expense-client';

const today = '2026-12-09';
const categories = [{ code: 'rent' }, { code: 'ads' }];
const accounts = [{ id: 'acct-1', sync_start_date: null }, { id: 'acct-2', sync_start_date: '2026-12-01' }];
const expense = (patch: Partial<ExpenseFormDraft> = {}): ExpenseFormDraft => ({
  category: 'rent', payee: Object.keys(payees)[0], description: Object.keys(descriptions)[0], currency: 'USD', amount: '120.00', date: today, receipt: false, ...patch,
});
const expenseCheck = (patch: Partial<ExpenseFormDraft> = {}) => validateFields(expenseFormFields(categories, today), expense(patch));
const ad = (patch: Partial<AdFormDraft> = {}): AdFormDraft => ({ account: 'acct-1', day: today, amount: '0', kind: 'base', reason: '', ...patch });
const adCheck = (patch: Partial<AdFormDraft> = {}) => validateFields(adFormFields(accounts, today), ad(patch));

describe('expense form fields (contract)', () => {
  it('the filled expense is valid and allows the general message', () => {
    const result = expenseCheck();
    expect(result.errors).toEqual([]);
    expect(generalMessageAllowed(result)).toBe(true);
  });
  it('every required expense field reports one message on itself', () => {
    const required = expenseFormFields(categories, today).filter(spec => spec.required);
    expect(required.length).toBe(6);
    for (const spec of required) {
      const draft = expense();
      (draft as unknown as Record<string, unknown>)[spec.name] = '';
      const result = validateFields(expenseFormFields(categories, today), draft);
      expect({ field: spec.id, ids: result.errors.map(error => error.id) }).toEqual({ field: spec.id, ids: [spec.id] });
      expect(generalMessageAllowed(result)).toBe(false);
    }
  });
  it('refuses bad money, a future date and a category outside the list', () => {
    expect(expenseCheck({ amount: '12,00' }).errors.map(error => error.id)).toEqual(['expense-amount']);
    expect(expenseCheck({ date: '2026-12-10' }).errors.map(error => error.id)).toEqual(['expense-date']);
    expect(expenseCheck({ date: '2026-12-10' }).errors[0].message).toContain('بعد النهارده');
    expect(expenseCheck({ date: '2026-02-31' }).errors.map(error => error.id)).toEqual(['expense-date']);
    expect(expenseCheck({ category: 'nope' }).errors.map(error => error.id)).toEqual(['expense-category']);
  });
  it('a base ad spend may be zero but an adjustment may not, and the reason is required for it', () => {
    expect(adCheck({ amount: '0', kind: 'base' }).errors).toEqual([]);
    expect(adCheck({ amount: '0', kind: 'adjustment' }).errors.map(error => error.id)).toEqual(['ad-amount', 'ad-reason']);
    expect(adCheck({ amount: '0', kind: 'adjustment' }).errors[0].message).toContain('أكبر من صفر');
    const noReason = adCheck({ amount: '-5.00', kind: 'adjustment', reason: '' });
    expect(noReason.errors.map(error => error.id)).toEqual(['ad-reason']);
    expect(adCheck({ amount: '-5.00', kind: 'adjustment', reason: Object.keys(adReasons)[0] }).errors).toEqual([]);
  });
  it('refuses a manual base record on an account that already started syncing', () => {
    const result = adCheck({ account: 'acct-2', kind: 'base', day: '2026-12-09' });
    expect(result.errors.map(error => error.id)).toEqual(['ad-day']);
    expect(result.errors[0].message).toContain('المزامنة');
  });
  it('the date field reports the plain label in its message, without the timezone hint', () => {
    const spec = expenseFormFields(categories, today).find(s => s.name === 'date')!;
    expect(spec.label).toBe('تاريخ المصروف');
    expect(expenseCheck({ date: '2026-12-10' }).errors[0].message.startsWith('تاريخ المصروف ')).toBe(true);
  });
});

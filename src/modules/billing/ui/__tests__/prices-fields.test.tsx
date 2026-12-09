import { describe, expect, it } from 'vitest';
import { generalMessageAllowed, validateFields } from '../../../../web/form';
import { newPriceFields, type NewPriceDraft } from '../prices-fields';

const today = '2026-12-09';
const packages = [{ id: 'pkg-1' }, { id: 'pkg-2' }];
const draft = (patch: Partial<NewPriceDraft> = {}): NewPriceDraft => ({ package_id: 'pkg-1', amount: '1200.00', effective_from: today, ...patch });
const check = (patch: Partial<NewPriceDraft> = {}) => validateFields(newPriceFields(today, packages), draft(patch));

describe('new price fields (contract)', () => {
  it('the filled price is valid and allows the general message', () => {
    const result = check();
    expect(result.errors).toEqual([]);
    expect(generalMessageAllowed(result)).toBe(true);
  });
  it('each required field reports one message on itself', () => {
    for (const [field, patch] of [['price-package', { package_id: '' }], ['price-amount', { amount: '' }], ['price-from', { effective_from: '' }]] as const) {
      const result = check(patch);
      expect({ field, ids: result.errors.map(error => error.id) }).toEqual({ field, ids: [field] });
      expect(generalMessageAllowed(result)).toBe(false);
    }
  });
  it('refuses a package outside the active list', () => {
    expect(check({ package_id: 'pkg-9' }).errors.map(error => error.id)).toEqual(['price-package']);
  });
  it('refuses bad money and a start date before today', () => {
    expect(check({ amount: '12,00' }).errors.map(error => error.id)).toEqual(['price-amount']);
    const early = check({ effective_from: '2026-12-08' });
    expect(early.errors.map(error => error.id)).toEqual(['price-from']);
    expect(early.errors[0].message).toContain('النهارده');
    expect(check({ effective_from: today }).errors).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { browserSearchKey, nameSearchClause, normalizeDigits, phoneSearchClause } from './search';

describe('shared search', () => {
  it('normalizes Arabic-Indic and Persian digits to Latin', () => {
    expect(normalizeDigits('٤٨١١')).toBe('4811');
    expect(normalizeDigits('٠١٠٤٣١٨')).toBe('0104318');
    expect(normalizeDigits('۹۹۹۹۹')).toBe('99999');
    expect(normalizeDigits('+٢٠١٠٤٣١٨٣٣٩١')).toBe('+201043183391');
  });
  it('searches a phone number typed in Arabic-Indic digits exactly like the Latin one', () => {
    expect(phoneSearchClause('phone_e164', '٤٨١١')).toEqual(phoneSearchClause('phone_e164', '4811'));
    expect(phoneSearchClause('phone_e164', '٠١٠٤٣١٨')).toEqual(phoneSearchClause('phone_e164', '0104318'));
    expect(phoneSearchClause('phone_e164', '٩٩٩٩٩')!.params[0]).toBe('%99999%');
    expect(phoneSearchClause('phone_e164', '٤٨')).toBeNull();
  });
  it('normalizes name letters and digits the same way for the name clause and the browser filter', () => {
    expect(nameSearchClause('f.parent_name', 'احمد')).toEqual(nameSearchClause('f.parent_name', 'أحمد'));
    expect(nameSearchClause('f.parent_name', 'اسماء')).toEqual(nameSearchClause('f.parent_name', 'أسماء'));
    expect(browserSearchKey('٤٨١١')).toBe('4811');
  });
});

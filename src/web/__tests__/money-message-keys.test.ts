import { describe, expect, it } from 'vitest';
import { moneyInputError, MONEY_MAX_TEXT } from '../../modules/billing/ui/money';

// ٩ ديسمبر ٢٠٢٦: سبب رفض خانة المبلغ بقى مفتاح في كتالوج الرسايل مش نص في `money.ts`.
// التست ده بيفشل قبل التحويل لأن الدالة كانت بترجّع النص نفسه، وبينجح بعده لأنه بيرجّع المفتاح.
describe('moneyInputError ترجّع مفاتيح الكتالوج', () => {
  it('كل حالة ليها مفتاحها', () => {
    expect(moneyInputError('')).toBe('moneyRequired');
    expect(moneyInputError('   ')).toBe('moneyRequired');
    expect(moneyInputError('1 000')).toBe('moneySpaces');
    expect(moneyInputError('1,5')).toBe('moneyComma');
    expect(moneyInputError('-5')).toBe('moneyNegative');
    expect(moneyInputError('−5')).toBe('moneyNegative');
    expect(moneyInputError('0')).toBe('moneyZero');
    expect(moneyInputError('1.234')).toBe('moneyDecimals');
    expect(moneyInputError('abc')).toBe('moneyNotNumber');
    expect(moneyInputError('90071992547409.92')).toEqual({ key: 'moneyCap', params: { max: MONEY_MAX_TEXT } });
  });
  it('المبلغ السليم مالوش مفتاح', () => {
    expect(moneyInputError('120.50')).toBeNull();
    expect(moneyInputError('90071992547409.91')).toBeNull();
  });
});

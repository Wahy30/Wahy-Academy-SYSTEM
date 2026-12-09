import { describe, expect, it } from 'vitest';
import { moneyInputError, moneyProblemText, MONEY_MAX_TEXT, splitProblemText } from '../../modules/billing/ui/money';

// جدول حالات خانة المبلغ: كل حالة سببها مختلف، وكل رسالة بتقول السبب والقيمة المسموحة.
// عيب QA 7 ديسمبر: «1.234» رقم صغير سليم الشكل كان بياخد رسالة السقف «أكبر مبلغ مسموح».
const cases: Array<[string, string | null]> = [
  ['', 'اكتب المبلغ. الخانة مطلوبة.'],
  ['   ', 'اكتب المبلغ. الخانة مطلوبة.'],
  ['120', null],
  ['120.5', null],
  ['120.50', null],
  ['١٢٠٫٥٠', null],
  ['1.234', 'المبلغ بأقصى خانتين عشريتين — اكتبه زي 120.00 أو 120.50.'],
  ['0.001', 'المبلغ بأقصى خانتين عشريتين — اكتبه زي 120.00 أو 120.50.'],
  ['120.00 ', null],
  ['1 20', 'المبلغ من غير مسافات — اكتبه زي 120.00.'],
  ['120,00', 'المبلغ بالفاصلة العشرية (.) مش بالفواصل — اكتبه زي 120.00.'],
  ['-5', 'المبلغ لازم يكون أكبر من صفر — المبلغ السالب مش مسموح.'],
  ['−5', 'المبلغ لازم يكون أكبر من صفر — المبلغ السالب مش مسموح.'],
  ['0', 'المبلغ لازم يكون أكبر من صفر.'],
  ['0.00', 'المبلغ لازم يكون أكبر من صفر.'],
  ['12345678901234567', 'أكبر مبلغ مسموح ' + MONEY_MAX_TEXT + '.'],
  ['abc', 'المبلغ لازم يكون رقم، زي 120.00.'],
];

describe('moneyInputError', () => {
  it.each(cases)('%s', (input, expected) => {
    const problem = moneyInputError(input);
    expect(problem === null ? null : moneyProblemText(problem)).toBe(expected);
  });
  it('السقف نفسه مقبول والسقف + قرش مرفوض', () => {
    expect(moneyInputError('90071992547409.91')).toBeNull();
    expect(moneyProblemText(moneyInputError('90071992547409.92')!)).toBe('أكبر مبلغ مسموح ' + MONEY_MAX_TEXT + '.');
  });
});

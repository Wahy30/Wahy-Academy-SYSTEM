import { expect, it } from 'vitest';
import { invoicesText, overdueInvoicesText } from '../format';
import { arabicDateText, periodShiftedText } from '../../shared/arabic';

// Gemini 83: «3 فاتورة» غلط — الجمع العربي الصح.
it('invoicesText uses proper Arabic number agreement', () => {
  expect([0, 1, 2, 3, 10, 11, 14, 99, 100].map(invoicesText)).toEqual(['0 فاتورة', 'فاتورة واحدة', 'فاتورتين', '3 فواتير', '10 فواتير', '11 فاتورة', '14 فاتورة', '99 فاتورة', '100 فاتورة']);
});
it('overdueInvoicesText agrees the adjective too', () => {
  expect([1, 2, 3, 11].map(overdueInvoicesText)).toEqual(['فاتورة واحدة متأخرة', 'فاتورتين متأخرتين', '3 فواتير متأخرة', '11 فاتورة متأخرة']);
});

// QA 5 ديسمبر: بانر الفترة المقفولة كان بيطبع التواريخ ISO بينما باقي الصفحة بتعرض «15 نوفمبر 2026».
it('التواريخ في بانر الفترة المقفولة بتتكتب عربي زي باقي الشاشة', () => {
  expect(arabicDateText('2026-11-15')).toBe('15 نوفمبر 2026');
  expect(arabicDateText('2026-01-01')).toBe('1 يناير 2026');
  expect(arabicDateText('مش تاريخ')).toBe('مش تاريخ');
  const banner = periodShiftedText('2026-11-15', '2026-12-01');
  expect(banner).toContain('(15 نوفمبر 2026)');
  expect(banner).toContain('بتاريخ 1 ديسمبر 2026');
  expect(banner).not.toContain('2026-11-15');
  expect(banner).not.toContain('2026-12-01');
});

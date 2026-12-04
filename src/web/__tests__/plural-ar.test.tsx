import { expect, it } from 'vitest';
import { invoicesText, overdueInvoicesText } from '../format';

// Gemini 83: «3 فاتورة» غلط — الجمع العربي الصح.
it('invoicesText uses proper Arabic number agreement', () => {
  expect([0, 1, 2, 3, 10, 11, 14, 99, 100].map(invoicesText)).toEqual(['0 فاتورة', 'فاتورة واحدة', 'فاتورتين', '3 فواتير', '10 فواتير', '11 فاتورة', '14 فاتورة', '99 فاتورة', '100 فاتورة']);
});
it('overdueInvoicesText agrees the adjective too', () => {
  expect([1, 2, 3, 11].map(overdueInvoicesText)).toEqual(['فاتورة واحدة متأخرة', 'فاتورتين متأخرتين', '3 فواتير متأخرة', '11 فاتورة متأخرة']);
});

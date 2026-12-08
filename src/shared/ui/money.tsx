import { CURRENCIES, type Currency } from '../../contracts/types';

/** عملة صالحة = واحدة من عملات العقد. نفس شرط billing/ui/client.ts بدون استيراد موديول تجاري. */
export const validCurrency = (v: unknown): v is Currency => CURRENCIES.includes(v as Currency);

/** المبلغ كنص واحد لكل الشاشات والتصدير والصور. المصدر الوحيد للصيغة. */
export function moneyText(amount: unknown, currency: unknown): string {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || !validCurrency(currency)) return 'مش متاح';
  const n = BigInt(amount), abs = n < 0n ? -n : n;
  const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(abs / 100n);
  const fraction = new Intl.NumberFormat('en-US', { minimumIntegerDigits: 2, useGrouping: false }).format(abs % 100n);
  return (n < 0n ? '\u2212' : '') + whole + '.' + fraction + ' ' + currency;
}

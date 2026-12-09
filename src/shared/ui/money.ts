import { CURRENCIES, type Currency } from '../../contracts/types';

/** عملة صالحة = واحدة من عملات العقد. نفس شرط billing/ui/client.ts بدون استيراد موديول تجاري. */
export const validCurrency = (v: unknown): v is Currency => CURRENCIES.includes(v as Currency);

/**
 * المبلغ كنص واحد لكل الشاشات والتصدير والصور. المصدر الوحيد للصيغة.
 * قرار أحمد ٨ ديسمبر: العملة لاحقة بس — الرقم نفسه موجود دايمًا.
 * عملة مش مسجّلة → المبلغ بالوحدات الكبرى من غير لاحقة: مش «مش متاح» (بتخفي رقم حقيقي)،
 * ومش وحدات صغرى (بتطبع رقم غلط)، ومش عملة مخترعة.
 * مدخل غلط (مش عدد صحيح، NaN، فوق 2^53) → «مش متاح».
 */
export function moneyText(amount: unknown, currency?: unknown): string {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) return 'مش متاح';
  const n = BigInt(amount), abs = n < 0n ? -n : n;
  const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(abs / 100n);
  const fraction = new Intl.NumberFormat('en-US', { minimumIntegerDigits: 2, useGrouping: false }).format(abs % 100n);
  const suffix = validCurrency(currency) ? ' ' + currency : '';
  return (n < 0n ? '\u2212' : '') + whole + '.' + fraction + suffix;
}

/**
 * المبلغ المكتوب (نص) ← قروش (عدد صحيح). أرقام عربية/فارسية مقبولة، وأقصى خانتين عشريتين، وأكبر من صفر.
 * انتقلت هنا من `billing/ui/money` (٩ ديسمبر ٢٠٢٦) عشان شاشات موديولات تانية تستعملها من غير حافة موديول→موديول.
 */
export function parseMinor(input:string):number|null {
  const s=input.trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace('٫','.');
  if(!/^\d{1,16}(?:\.\d{1,2})?$/.test(s))return null;
  const [whole='',fraction='']=s.split('.'),n=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  return n>0n&&n<=BigInt(Number.MAX_SAFE_INTEGER)?Number(n):null;
}

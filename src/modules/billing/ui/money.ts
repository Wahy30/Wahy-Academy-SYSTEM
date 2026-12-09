import { type Allocation } from './client';
import { moneyText } from '../../../shared/ui/money';
import { formMessage, type FormMessageKey } from '../../../web/form';
export { moneyText };
// Both contract currencies use two minor-unit digits. Never multiply a floating decimal by 100.
export function parseMinor(input:string):number|null {
  const s=input.trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace('٫','.');
  if(!/^\d{1,16}(?:\.\d{1,2})?$/.test(s))return null;
  const [whole='',fraction='']=s.split('.'),n=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  return n>0n&&n<=BigInt(Number.MAX_SAFE_INTEGER)?Number(n):null;
}
/** أكبر مبلغ ممكن في أي خانة فلوس (Number.MAX_SAFE_INTEGER بالقروش) — الرسالة بتقوله للمستخدم بالرقم. */
export const MONEY_MAX_TEXT='90,071,992,547,409.91';
/**
 * سبب رفض خانة المبلغ: مفتاح في كتالوج الرسايل، أو مفتاح ببارامتر — نفس شكل `corrections-fields`
 * و`staff-payroll-fields`. مفيش نص رسالة في الملف ده (٩ ديسمبر ٢٠٢٦).
 * الحالات والترتيب زي ما كانوا بالحرف: المسافة والفاصلة قبل فحص السقف، وعدد الخانات العشرية قبل السقف.
 */
export type MoneyProblem = FormMessageKey | { key: FormMessageKey; params: Record<string, string | number> };

/** نص الرسالة من الكتالوج. الشاشة بترندره، مش بتكتبه. */
export function moneyProblemText(problem: MoneyProblem): string {
  return typeof problem === 'string'
    ? formMessage(problem, { label: 'المبلغ', value: '' })
    : formMessage(problem.key, { label: 'المبلغ', value: '', params: problem.params });
}

export function moneyInputError(input:string):MoneyProblem|null {
  const raw=input.trim();
  if(!raw)return 'moneyRequired';
  if(parseMinor(raw)!==null)return null;
  // الترتيب مهم: المسافة والفاصلة بتتقال قبل فحص «رقم سليم فوق السقف»، وإلا الاتنين ياخدوا رسالة السقف.
  if(/\s/.test(raw))return 'moneySpaces';
  if(raw.includes(','))return 'moneyComma';
  const latin=raw.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace('٫','.');
  if(/^[-−]/.test(latin))return 'moneyNegative';
  if(/^0*(?:\.0{1,2})?$/.test(latin))return 'moneyZero';
  // عيب QA 7 ديسمبر (الدفعة التانية): «1.234» كان بياخد رسالة السقف — رقم صغير وبيتقال له أكبر مبلغ مسموح.
  if(/^\d*\.\d{3,}$/.test(latin))return 'moneyDecimals';
  if(/^\d+(?:\.\d+)?$/.test(latin))return { key: 'moneyCap', params: { max: MONEY_MAX_TEXT } };
  return 'moneyNotNumber';
}
/**
 * سبب رفض توزيع الدفعة — نص واحد بيقول الفرق بالرقم والاتجاه (عيب QA 7 ديسمبر: رسالة واحدة
 * لأربع حالات: مفيش توزيع، فاتورة مكررة، المجموع أقل، المجموع أكبر).
 */
export function splitProblemText(total:number,allocations:readonly Allocation[],currency:string):string|null {
  if(!allocations.length)return 'مفيش توزيع. ضيف سطر توزيع على فاتورة قبل ما تكمل.';
  const seen=new Set<string>();
  for(const a of allocations){if(seen.has(a.invoice_id))return 'نفس الفاتورة متكررة في التخصيص. اجمع المبلغين في سطر واحد وجرّب تاني.';seen.add(a.invoice_id);}
  let left=total;
  for(const a of allocations)left-=a.amount;
  if(left===0)return null;
  const diff=moneyText(left<0?-left:left,currency);
  return left>0
    ? `مجموع التخصيصات أقل من مبلغ الدفعة بـ ${diff}. وزّع الباقي على فاتورة أو قلّل مبلغ الدفعة.`
    : `مجموع التخصيصات أكبر من مبلغ الدفعة بـ ${diff}. قلّل التخصيص أو زوّد مبلغ الدفعة.`;
}

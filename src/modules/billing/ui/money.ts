import { validCurrency, type Allocation } from './client';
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
 * سبب رفض خانة مبلغ — السبب والقيمة المسموحة والخطوة (قاعدة رسائل الخطأ 4 ديسمبر 2026، عيب QA 7 ديسمبر:
 * خانة المبلغ كانت بتقبل نص ومسافة وفاصلة عشرية وسالب وصفر، وكلهم بيعدّوا لرسالة عامة مش بتقول الخانة).
 */
export function moneyInputError(input:string):string|null {
  const raw=input.trim();
  if(!raw)return 'اكتب المبلغ. الخانة مطلوبة.';
  if(parseMinor(raw)!==null)return null;
  // الترتيب مهم: المسافة والفاصلة بتتقال قبل فحص «رقم سليم فوق السقف»، وإلا الاتنين ياخدوا رسالة السقف.
  if(/\s/.test(raw))return 'المبلغ من غير مسافات — اكتبه زي 120.00.';
  if(raw.includes(','))return 'المبلغ بالفاصلة العشرية (.) مش بالفواصل — اكتبه زي 120.00.';
  const latin=raw.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace('٫','.');
  if(/^[-−]/.test(latin))return 'المبلغ لازم يكون أكبر من صفر — المبلغ السالب مش مسموح.';
  if(/^0*(?:\.0{1,2})?$/.test(latin))return 'المبلغ لازم يكون أكبر من صفر.';
  // عيب QA 7 ديسمبر (الدفعة التانية): «1.234» كان بياخد رسالة السقف — رقم صغير وبيتقال له أكبر مبلغ مسموح.
  // السبب الحقيقي هو عدد الخانات العشرية، فبقى ليه رسالته قبل فحص السقف.
  if(/^\d*\.\d{3,}$/.test(latin))return 'المبلغ بأقصى خانتين عشريتين — اكتبه زي 120.00 أو 120.50.';
  if(/^\d+(?:\.\d+)?$/.test(latin))return 'أكبر مبلغ مسموح '+MONEY_MAX_TEXT+'.';
  return 'المبلغ لازم يكون رقم، زي 120.00.';
}
export function moneyText(amount:unknown,currency:unknown):string {
  if(typeof amount!=='number'||!Number.isSafeInteger(amount)||!validCurrency(currency))return 'مش متاح';
  const n=BigInt(amount),abs=n<0n?-n:n,whole=new Intl.NumberFormat('en-US',{maximumFractionDigits:0}).format(abs/100n),fraction=new Intl.NumberFormat('en-US',{minimumIntegerDigits:2,useGrouping:false}).format(abs%100n);
  return (n<0n?'−':'')+whole+'.'+fraction+' '+currency;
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

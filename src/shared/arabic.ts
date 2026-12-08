/** عدد الفواتير بالجمع العربي الصح: 1 فاتورة واحدة، 2 فاتورتين، 3-10 فواتير، 11+ فاتورة (Gemini 83). مشترك بين الواجهة والمساعد (Dot round 10). */
export function invoicesText(n: number): string {
  if (n === 1) return 'فاتورة واحدة';
  if (n === 2) return 'فاتورتين';
  if (n >= 3 && n <= 10) return `${n} فواتير`;
  return `${n} فاتورة`;
}

/** نفس الجمع مع الصفة «متأخرة» (فاتورتين متأخرتين). */
export function overdueInvoicesText(n: number): string {
  return n === 2 ? 'فاتورتين متأخرتين' : `${invoicesText(n)} متأخرة`;
}

import { ARABIC_MONTHS } from './months';
export { ARABIC_MONTHS };
/** 2026-11 ← «نوفمبر 2026»: اسم الشهر والسنة لرسالة الفترة المقفولة (Phase G). نص مش فترة بيرجع زي ما هو. */
export function arabicMonthText(period: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return period;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? `${ARABIC_MONTHS[month - 1]} ${m[1]}` : period;
}
/** 2026-11-15 ← «15 نوفمبر 2026»: نفس صيغة باقي الشاشة، وأرقام لاتينية (قرار 5 ديسمبر). نص مش تاريخ بيرجع زي ما هو. */
/** وقت كامل ← «9:30 ص» بتوقيت القاهرة، أرقام لاتينية زي باقي الشاشة. */
export function cairoTimeText(instant: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(instant));
  const hour = Number(parts.find(p => p.type === 'hour')!.value), minute = parts.find(p => p.type === 'minute')!.value;
  return `${hour % 12 === 0 ? 12 : hour % 12}:${minute} ${hour < 12 ? 'ص' : 'م'}`;
}
/** وقت كامل ← «7 ديسمبر 2026» بتوقيت القاهرة (مش يوم UTC). */
export function cairoDateText(instant: string): string {
  return arabicDateText(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant)));
}
export function arabicDateText(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? `${Number(m[3])} ${ARABIC_MONTHS[month - 1]} ${m[1]}` : iso;
}
/** بانر الفترة المقفولة: تاريخ القيد اتزحزح لأول فترة مفتوحة، وتاريخ الفاتورة نفسه ما اتغيّرش (زي أودو 19). */
export function periodShiftedText(invoiceDate: string, postingDate: string): string {
  return `شهر تاريخ الفاتورة (${arabicDateText(invoiceDate)}) مقفول في الحسابات، فالقيد اتسجل في أول فترة مفتوحة بتاريخ ${arabicDateText(postingDate)}. تاريخ الفاتورة نفسه ما اتغيّرش.`;
}

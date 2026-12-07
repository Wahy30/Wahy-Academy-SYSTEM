// مصدر واحد لحساب خصم الفاتورة (قرار الأب 7 ديسمبر 2026: «الخصم على البند لازم يكمّل خصم الفاتورة، مش يتداخل معاه»).
// القاعدة: خصم الفاتورة بيتحسب على **صافي البنود** = إجمالي البنود ناقص خصومات البنود، مش على الإجمالي الخام،
// وبيتوزّع بالترتيب على المتاح في كل بند (قيمته ناقص خصمه) — فالخصمين بيكمّلوا بعض ومبيتضاعفوش.
// الشاشة (preview في ui/invoice/validation.ts) والسيرفر (normalizeDraft في invoice-drafts.ts) بينادوا الدالة دي،
// فمستحيل يطلعوا رقمين مختلفين من نفس المدخلات. أعداد صحيحة بالقرش (minor units) بس.
import { reasonText } from './reason-text';

export type DiscountKind = { mode: 'amount' | 'bps'; value: number };
export type DiscountLineInput = { amount: number; discount: DiscountKind; label?: string };
export type DiscountLineTotals = { line_discount: number; invoice_discount: number };
export type DiscountTotals = {
  subtotal: number;      // إجمالي البنود قبل أي خصم
  line_total: number;    // مجموع خصومات البنود
  net: number;           // صافي البنود بعد خصومات البنود — ده أساس خصم الفاتورة
  invoice_discount: number;
  discount_total: number;
  total: number;
  cap_bps: number;
  lines: DiscountLineTotals[];
};
export type DiscountErrorCode = 'line_discount_over_percent' | 'line_discount_over_amount' | 'invoice_discount_over_net' | 'total_not_positive' | 'over_cap' | 'unsafe_integer';
/** الفشل بيحمل الأرقام الحقيقية عشان الرسالة تقول السبب والحد المسموح، مش جملة عامة. */
export type DiscountFailure = { ok: false; error: DiscountErrorCode; used?: number; limit?: number; cap_bps?: number; label?: string };
export type DiscountResult = { ok: true; totals: DiscountTotals } | DiscountFailure;

/** نسبة مقروءة من الأساس بوينت (2000 ← «20٪») عشان الرسالة تقول السقف الحقيقي مش كود. */
export function bpsText(bps: number): string {
  const v = bps / 100;
  return String(Number.isInteger(v) ? v : Number(v.toFixed(2))) + '٪';
}

/** مبلغ بالقرش لصيغة مقروءة (10101 ← «101.01»). */
export function moneyText(minor: number): string {
  const b = BigInt(minor);
  return String(b / 100n) + '.' + String(b % 100n).padStart(2, '0');
}

/** مبلغ الخصم على أساس معيّن: مبلغ ثابت زي ما هو، أو نسبة بالأساس بوينت بتقريب نص لفوق. */
export function discountAmount(discount: DiscountKind, base: number): number {
  return discount.mode === 'amount' ? discount.value : Number((BigInt(base) * BigInt(discount.value) + 5000n) / 10000n);
}

export function invoiceDiscountTotals(lines: readonly DiscountLineInput[], discount: DiscountKind, capBps: number): DiscountResult {
  const out: DiscountLineTotals[] = [];
  let subtotal = 0, lineTotal = 0;
  for (const l of lines) {
    // نسبة أكبر من ١٠٠٪: الرسالة بتقول النسبة والحد، مش «راجع مبالغ البنود» العامة (عيب قياس 7 ديسمبر).
    if (l.discount.mode === 'bps' && l.discount.value > 10000) return { ok: false, error: 'line_discount_over_percent', used: l.discount.value, limit: 10000, label: l.label };
    const d = discountAmount(l.discount, l.amount);
    if (d > l.amount) return { ok: false, error: 'line_discount_over_amount', used: d, limit: l.amount, label: l.label };
    subtotal += l.amount; lineTotal += d;
    if (!Number.isSafeInteger(subtotal) || !Number.isSafeInteger(lineTotal)) return { ok: false, error: 'unsafe_integer' };
    out.push({ line_discount: d, invoice_discount: 0 });
  }
  const net = subtotal - lineTotal;
  const invoiceDiscount = discountAmount(discount, net);
  if (invoiceDiscount > net) return { ok: false, error: 'invoice_discount_over_net', used: invoiceDiscount, limit: net };
  const discountTotal = lineTotal + invoiceDiscount, total = subtotal - discountTotal;
  if (total <= 0) return { ok: false, error: 'total_not_positive', used: discountTotal, limit: subtotal };
  if (BigInt(discountTotal) * 10000n > BigInt(subtotal) * BigInt(capBps)) return { ok: false, error: 'over_cap', used: discountTotal, limit: subtotal, cap_bps: capBps };
  // التوزيع: كل بند بياخد من خصم الفاتورة لحد المتاح فيه بعد خصمه، والباقي بيروح للي بعده. مش بالنسبة — توزيع نسبي قرار منتج.
  let left = invoiceDiscount;
  for (let i = 0; i < out.length; i++) {
    const take = Math.min(left, lines[i]!.amount - out[i]!.line_discount);
    out[i]!.invoice_discount = take; left -= take;
  }
  return { ok: true, totals: { subtotal, line_total: lineTotal, net, invoice_discount: invoiceDiscount, discount_total: discountTotal, total, cap_bps: capBps, lines: out } };
}

/** الرسالة العربية للفشل: السبب الحقيقي + القيمة المسموحة + خطوة الإصلاح، وبنفس الأرقام على الشاشة وفي الـAPI. */
export function discountProblemText(f: DiscountFailure): string {
  const used = moneyText(f.used ?? 0), limit = moneyText(f.limit ?? 0);
  // «مين» (البند) + «كام» (القيمة) + «الحد» — رسالة من غير التلاتة مش رسالة (قاعدة الأب 7 ديسمبر).
  const who = f.label === undefined || f.label === '' ? 'خصم البند' : `خصم البند «${f.label}»`;
  switch (f.error) {
    case 'line_discount_over_percent':
      return `${who} ${bpsText(f.used ?? 0)} أكبر من 100٪. قلّل النسبة لحد 100٪ أو أقل.`;
    case 'line_discount_over_amount':
      return `${who} (${used}) أكبر من قيمة البند (${limit}). قلّل خصم البند لحد ${limit} أو أقل.`;
    case 'invoice_discount_over_net':
      return `خصم الفاتورة (${used}) أكبر من صافي البنود بعد خصومات البنود (${limit}). قلّل خصم الفاتورة لحد ${limit} أو أقل.`;
    case 'total_not_positive':
      return `إجمالي الخصم (${used}) وصل لقيمة البنود (${limit})، وصافي الفاتورة لازم يبقى أكبر من صفر. قلّل الخصم.`;
    case 'over_cap': {
      // النسبة المعروضة هي الخصم الفعلي (خصم ÷ إجمالي البنود)، مش الصافي — الصافي كان بيطلع نسبة مقلوبة.
      const subtotal = f.limit ?? 0, capBps = f.cap_bps ?? 0;
      const pct = subtotal > 0 ? bpsText(Number((BigInt(f.used ?? 0) * 10000n) / BigInt(subtotal))) : bpsText(0);
      return reasonText('discount_over_cap', { used: pct, cap: bpsText(capBps) });
    }
    default:
      return 'المبلغ أكبر من الرقم المسموح. قلّل المبالغ والخصومات وبعدها احفظ.';
  }
}

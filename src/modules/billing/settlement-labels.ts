// مصدر واحد لنصوص حالة التسوية وحالة المستند — القايمة والتصدير والصفحة وصورة الفاتورة كلهم بيقروا من هنا.
// قرار المنسق 7 ديسمبر 2026: «مفيش عمود واحد مدموج. القايمة والتصدير يقرأوا نفس التصنيف.»
import type { DocumentState, SettlementState } from './invoice-state';
import type { FormStatusStep } from '../../web/form/form-status-types';
export const SETTLEMENT_TEXT: Record<SettlementState, string> = {
  unsettled: 'غير مسددة',
  partially_settled: 'مسوّاة جزئيًا',
  settled_in_full: 'مسددة بالكامل',
  settled_by_credit: 'مسوّاة بإشعار دائن',
  mixed_settlement: 'تسوية مختلطة',
};
export const DOCUMENT_TEXT: Record<DocumentState, string> = { draft: 'مسودة', issued: 'صادرة', void: 'ملغاة' };
/**
 * الحالة المركبة (عيب 00237، 7 ديسمبر 2026): «مسوّاة جزئيًا» لوحدها بتضيّع نوع التغطية، فالشريط كان
 * بيبلّع جزء من الحالة والسطر تحته يقولها كاملة. الشريط والسطر بيقروا من هنا — نص واحد، مش نسختين.
 * وبيسمّي التغطية اللي موجودة فعلًا: إشعار دائن ≠ رصيد مطبّق (عيب 00239).
 */
export const settlementHeadline = (s: string | null | undefined, coverage: { note?: boolean; credit?: boolean } = {}): string => {
  if (s !== 'partially_settled') return settlementText(s);
  const both = !!coverage.note && !!coverage.credit;
  if (both) return SETTLEMENT_TEXT.partially_settled + ' بإشعار دائن ورصيد مطبّق';
  if (coverage.note) return SETTLEMENT_TEXT.partially_settled + ' بإشعار دائن';
  if (coverage.credit) return SETTLEMENT_TEXT.partially_settled + ' برصيد مطبّق';
  return SETTLEMENT_TEXT.partially_settled;
};
export const settlementText = (s: string | null | undefined): string =>
  s && Object.prototype.hasOwnProperty.call(SETTLEMENT_TEXT, s) ? SETTLEMENT_TEXT[s as SettlementState] : 'مش متاحة';
export const documentText = (s: string | null | undefined): string =>
  s && Object.prototype.hasOwnProperty.call(DOCUMENT_TEXT, s) ? DOCUMENT_TEXT[s as DocumentState] : 'مش متاحة';

/**
 * خطوات شريط حالة المستند — دالة نقية عشان تتست لوحدها. كانت في نسخة محلية للشاشة (`InvoiceStatusBar`)
 * واتنقلت هنا مع توحيد الشريط في موجة ٤: الشريط نفسه `RecordStatusBar` المشترك، والمنطق الدوميني هنا.
 * الشريط لمرحلة المستند بس (مسودة ← صادرة)، لأن التسوية مش مراحل بتمشي بالترتيب — والتسوية نصها
 * في `settlementHeadline` ومكانها الشريط المايل.
 */
export type InvoiceBarState = 'draft' | 'issued' | 'void';
const INVOICE_LIFECYCLE: FormStatusStep<InvoiceBarState>[] = [{ key: 'draft', label: DOCUMENT_TEXT.draft }, { key: 'issued', label: DOCUMENT_TEXT.issued }];
export function invoiceBarSteps(document: string | null | undefined): { steps: FormStatusStep<InvoiceBarState>[]; active: InvoiceBarState } {
  if (document === 'draft') return { steps: INVOICE_LIFECYCLE, active: 'draft' };
  if (document === 'void') return { steps: [{ key: 'void', label: DOCUMENT_TEXT.void }], active: 'void' };
  return { steps: INVOICE_LIFECYCLE, active: 'issued' };
}

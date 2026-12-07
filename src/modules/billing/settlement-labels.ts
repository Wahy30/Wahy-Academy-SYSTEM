// مصدر واحد لنصوص حالة التسوية وحالة المستند — القايمة والتصدير والصفحة وصورة الفاتورة كلهم بيقروا من هنا.
// قرار المنسق 7 ديسمبر 2026: «مفيش عمود واحد مدموج. القايمة والتصدير يقرأوا نفس التصنيف.»
import type { DocumentState, SettlementState } from './invoice-state';
export const SETTLEMENT_TEXT: Record<SettlementState, string> = {
  unsettled: 'غير مسددة',
  partially_settled: 'مسوّاة جزئيًا',
  settled_in_full: 'مسددة بالكامل',
  settled_by_credit: 'مسوّاة بإشعار دائن',
  mixed_settlement: 'تسوية مختلطة',
  no_amount_due: 'بدون مبلغ مستحق',
};
export const DOCUMENT_TEXT: Record<DocumentState, string> = { draft: 'مسودة', issued: 'صادرة', void: 'ملغاة' };
export const settlementText = (s: string | null | undefined): string =>
  s && Object.prototype.hasOwnProperty.call(SETTLEMENT_TEXT, s) ? SETTLEMENT_TEXT[s as SettlementState] : 'مش متاحة';
export const documentText = (s: string | null | undefined): string =>
  s && Object.prototype.hasOwnProperty.call(DOCUMENT_TEXT, s) ? DOCUMENT_TEXT[s as DocumentState] : 'مش متاحة';

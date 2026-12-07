// شريط حالة الفاتورة — **عرض بس** (FormStatusbar بيرسم <li> مش أزرار: المستخدم مايغيّرش الحالة منه).
// قرار أحمد 7 ديسمبر 2026 (توحيد المعمارية، زي أودو): الأسهم لدورة حياة المستند بس (مسودة ← صادرة)،
// لأن التسوية مش مراحل بتمشي بالترتيب. حالة التسوية شارة جنب الأسهم، ونصها من `settlementHeadline`
// (نفس مصدر السطر تحت والقايمة) — فالشارة مستحيل تقول «مسددة» والسطر يقول «مسوّاة بإشعار دائن».
import type { ReactNode } from 'react';
import { FormStatusbar, type FormStatusStep } from '../../../../web/form/FormStatusbar';
import { DOCUMENT_TEXT, SETTLEMENT_TEXT, settlementHeadline } from '../../settlement-labels';
import { settlementTone } from '../../ribbon-state';
import { StatusPill } from '../../../../web/status/StatusPill';

export type InvoiceBarState = 'draft' | 'issued' | 'void';
const LIFECYCLE: FormStatusStep<InvoiceBarState>[] = [{ key: 'draft', label: DOCUMENT_TEXT.draft }, { key: 'issued', label: DOCUMENT_TEXT.issued }];

/** خطوات الشريط + شارة التسوية — دالة نقية عشان تتست لوحدها. */
export function invoiceBarSteps(document: string | null | undefined, settlement: string | null | undefined, coverage: { note?: boolean; credit?: boolean } = {}): { steps: FormStatusStep<InvoiceBarState>[]; active: InvoiceBarState; badge: string | null } {
  if (document === 'draft') return { steps: LIFECYCLE, active: 'draft', badge: null };
  if (document === 'void') return { steps: [{ key: 'void', label: DOCUMENT_TEXT.void }], active: 'void', badge: null };
  // رد ناقص من عميل قديم (مفيش settlement أو قيمة مش معروفة) ← «غير مسددة»، مش حالة مخترعة.
  const known = settlement && Object.prototype.hasOwnProperty.call(SETTLEMENT_TEXT, settlement) ? settlement : 'unsettled';
  return { steps: LIFECYCLE, active: 'issued', badge: settlementHeadline(known, coverage) };
}

export function InvoiceStatusBar({ document, settlement, coverage, children }: { document?: string | null; settlement?: string | null; coverage?: { note?: boolean; credit?: boolean }; children?: ReactNode }) {
  const { steps, active, badge } = invoiceBarSteps(document, settlement, coverage);
  // نفس خريطة الدرجة المشتركة (`ribbon-state.ts`): الشارة هنا شكلها زي شارة القايمة وصفحة الفاتورة بالظبط.
  const known = settlement && Object.prototype.hasOwnProperty.call(SETTLEMENT_TEXT, settlement) ? settlement : 'unsettled';
  const tone = badge && document !== 'void' && document !== 'draft' ? settlementTone(known) : undefined;
  return <FormStatusbar states={steps} activeKey={active} badge={badge ? <StatusPill tone={tone}>{badge}</StatusPill> : null} statusLabel="حالة الفاتورة" actionsLabel="إجراءات الفاتورة">{children}</FormStatusbar>;
}

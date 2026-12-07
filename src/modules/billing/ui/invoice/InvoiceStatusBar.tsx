// شريط حالة الفاتورة — **عرض بس** (FormStatusbar بيرسم <li> مش أزرار: المستخدم مايغيّرش الحالة منه).
// قرار أحمد 7 ديسمبر 2026 (توحيد المعمارية، زي أودو): الأسهم لدورة حياة المستند بس (مسودة ← صادرة)،
// لأن التسوية مش مراحل بتمشي بالترتيب. وشارة التسوية اتشالت من الشريط خالص بعد ما بقت مكرّرة مع
// الشريط المايل على الفاتورة — نص التسوية ليه مصدر واحد: `settlementHeadline`.
import type { ReactNode } from 'react';
import { FormStatusbar, type FormStatusStep } from '../../../../web/form/FormStatusbar';
import { DOCUMENT_TEXT } from '../../settlement-labels';

export type InvoiceBarState = 'draft' | 'issued' | 'void';
const LIFECYCLE: FormStatusStep<InvoiceBarState>[] = [{ key: 'draft', label: DOCUMENT_TEXT.draft }, { key: 'issued', label: DOCUMENT_TEXT.issued }];

/** خطوات الشريط — دالة نقية عشان تتست لوحدها. الشريط لمرحلة المستند بس (قرار أحمد 7 ديسمبر 2026). */
export function invoiceBarSteps(document: string | null | undefined): { steps: FormStatusStep<InvoiceBarState>[]; active: InvoiceBarState } {
  if (document === 'draft') return { steps: LIFECYCLE, active: 'draft' };
  if (document === 'void') return { steps: [{ key: 'void', label: DOCUMENT_TEXT.void }], active: 'void' };
  return { steps: LIFECYCLE, active: 'issued' };
}

export function InvoiceStatusBar({ document, children }: { document?: string | null; children?: ReactNode }) {
  const { steps, active } = invoiceBarSteps(document);
  // قرار أحمد 7 ديسمبر 2026: شارة التسوية اتشالت من الشريط — الشريط المايل على الفاتورة نفسها بيقولها،
  // وكانت مكرّرة في مكانين. الشريط بقى لمرحلة المستند بس (مسودة ← صادرة)، ومفيش خانة فاضية مكانها.
  return <FormStatusbar states={steps} activeKey={active} statusLabel="حالة الفاتورة" actionsLabel="إجراءات الفاتورة">{children}</FormStatusbar>;
}

// شريط حالة الفاتورة — **عرض بس** (FormStatusbar بيرسم <li> مش أزرار: المستخدم مايغيّرش الحالة منه).
// قرار أحمد 7 ديسمبر 2026 (توحيد المعمارية، زي أودو): الأسهم لدورة حياة المستند بس (مسودة ← صادرة)،
// لأن التسوية مش مراحل بتمشي بالترتيب. حالة التسوية شارة جنب الأسهم، ونصها من `settlementHeadline`
// (نفس مصدر السطر تحت والقايمة) — فالشارة مستحيل تقول «مسددة» والسطر يقول «مسوّاة بإشعار دائن».
import type { ReactNode } from 'react';
import { FormStatusbar, type FormStatusStep } from '../../../../web/form/FormStatusbar';
import { StatusBar } from '../../../../web/status-bar/StatusBar';
import { DOCUMENT_TEXT, SETTLEMENT_TEXT, settlementHeadline } from '../../settlement-labels';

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
  // قرار المالك 7 ديسمبر 2026: الشكل أودو 14 — سهمان (دورة حياة المستند) + شارة التسوية جنبهم، بنفس مصدر الكلام.
  // الشريط عرض بس زي أودو (شريطها نفسه غير قابل للضغط)، فالضغط مش مفعّل هنا؛ الإجراءات في الزراير اللي جوه
  // الحاوية وبتعدي على بوابة السيرفر (`ActionButton`)، عشان ما يبقاش في الشريط منطق صلاحيات ولا طريق تاني للإجراء.
  const bar = <StatusBar states={steps} current={active} label="حالة الفاتورة" />;
  return <FormStatusbar states={steps} activeKey={active} badge={badge} statusLabel="حالة الفاتورة" actionsLabel="إجراءات الفاتورة" renderStates={() => bar}>{children}</FormStatusbar>;
}

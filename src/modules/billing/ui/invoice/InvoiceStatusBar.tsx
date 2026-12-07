// شريط حالة الفاتورة — **عرض بس** (FormStatusbar بيرسم <li> مش أزرار: المستخدم مايغيّرش الحالة منه).
// قرار اللجنة 7 ديسمبر 2026: مصدره الوحيد تصنيف التسوية المشتق اللي السيرفر بيبعته (`invoiceState`)،
// مش قايمة خيارات ثابتة ولا العمود المخزّن — عشان الشريط مايقولش «مسددة» والسطر تحته يقول «مسوّاة بإشعار دائن».
import type { ReactNode } from 'react';
import { FormStatusbar, type FormStatusStep } from '../../../../web/form/FormStatusbar';
import { DOCUMENT_TEXT, SETTLEMENT_TEXT, settlementHeadline } from '../../settlement-labels';

export type InvoiceBarState = 'draft' | 'void' | 'unsettled' | 'partially_settled' | 'settled_in_full' | 'settled_by_credit' | 'mixed_settlement';
const SETTLEMENT_KEYS = ['unsettled', 'partially_settled', 'settled_in_full', 'settled_by_credit', 'mixed_settlement'] as const;
const SETTLEMENT_STEPS: FormStatusStep<InvoiceBarState>[] = SETTLEMENT_KEYS.map(k => ({ key: k, label: SETTLEMENT_TEXT[k] }));

/** خطوات الشريط والحالة النشطة من حالة المستند وحالة التسوية — دالة نقية عشان تتست لوحدها. */
export function invoiceBarSteps(document: string | null | undefined, settlement: string | null | undefined, coverage: { note?: boolean; credit?: boolean } = {}): { steps: FormStatusStep<InvoiceBarState>[]; active: InvoiceBarState } {
  if (document === 'draft') return { steps: [{ key: 'draft', label: DOCUMENT_TEXT.draft }], active: 'draft' };
  if (document === 'void') return { steps: [{ key: 'void', label: DOCUMENT_TEXT.void }], active: 'void' };
  const wanted = settlement as InvoiceBarState | null | undefined;
  const active = wanted && SETTLEMENT_STEPS.some(s => s.key === wanted) ? wanted : 'unsettled';
  // عيب 00237: الحالة النشطة بتاخد نصها من نفس دالة السطر — «مسوّاة جزئيًا بإشعار دائن» بدل «مسوّاة جزئيًا».
  const steps = SETTLEMENT_STEPS.map(s => s.key === active ? { ...s, label: settlementHeadline(s.key, coverage) } : s);
  return { steps, active };
}

export function InvoiceStatusBar({ document, settlement, coverage, children }: { document?: string | null; settlement?: string | null; coverage?: { note?: boolean; credit?: boolean }; children?: ReactNode }) {
  const { steps, active } = invoiceBarSteps(document, settlement, coverage);
  return <FormStatusbar states={steps} activeKey={active} statusLabel="حالة الفاتورة" actionsLabel="إجراءات الفاتورة">{children}</FormStatusbar>;
}

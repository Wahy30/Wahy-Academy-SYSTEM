// شريط حالة الفاتورة على نمط أودو 19 (`o_statusbar_status`): حالات الفاتورة بالترتيب في سطر واحد،
// الحالة الحالية هي المضغوطة، والأزرار اللي بتتغير بحسب الحالة على نفس السطر (زي أزرار أودو جنب الحالة).
// التسميات من قاموس السداد المعتمد (قرار 5 ديسمبر) — مش تسميات إنجليزية مترجمة حرفيًا.
import type { ReactNode } from 'react';
import { FormStatusbar } from '../../../../web/form/FormStatusbar';
import { settlementLabels } from '../parts';

export type InvoiceState = 'draft' | 'open' | 'partial' | 'paid' | 'void';
export const INVOICE_STATES: { key: InvoiceState; label: string }[] = [
  { key: 'draft', label: 'مسودة' },
  { key: 'open', label: settlementLabels.open ?? 'غير مسددة' },
  { key: 'partial', label: settlementLabels.partial ?? 'مسددة جزئيًا' },
  { key: 'paid', label: settlementLabels.paid ?? 'مسددة' },
  { key: 'void', label: settlementLabels.void ?? 'ملغاة' },
];

export function InvoiceStatusBar({ state, children }: { state: InvoiceState; children?: ReactNode }) {
  return <FormStatusbar states={INVOICE_STATES} activeKey={state} statusLabel="حالة الفاتورة" actionsLabel="إجراءات الفاتورة">{children}</FormStatusbar>;
}

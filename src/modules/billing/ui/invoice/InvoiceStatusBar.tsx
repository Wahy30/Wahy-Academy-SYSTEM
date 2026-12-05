// شريط حالة الفاتورة على نمط أودو 19 (`o_statusbar_status`): حالات الفاتورة بالترتيب في سطر واحد،
// الحالة الحالية هي المضغوطة، والأزرار اللي بتتغير بحسب الحالة على نفس السطر (زي أزرار أودو جنب الحالة).
// التسميات من قاموس السداد المعتمد (قرار 5 ديسمبر) — مش تسميات إنجليزية مترجمة حرفيًا.
import type { ReactNode } from 'react';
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
  return <div className="invoice-statusbar">
    {/* الحالات مؤشرات مش أزرار: الحالة بتتغيّر بالفعل المحاسبية المصرّح بها بس (مفيش قفز حر بين الحالات). */}
    <ol className="inv-states" aria-label="حالة الفاتورة">
      {INVOICE_STATES.map(s => <li key={s.key} className={'inv-state' + (s.key === state ? ' active' : '')}
        aria-current={s.key === state ? 'step' : undefined}>{s.label}</li>)}
    </ol>
    {children && <div className="inv-state-actions">{children}</div>}
  </div>;
}

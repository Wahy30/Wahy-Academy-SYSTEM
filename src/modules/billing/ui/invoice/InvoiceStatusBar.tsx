// شريط حالة الفاتورة على نمط أودو 19 (`o_statusbar_status`): حالات الفاتورة بالترتيب في سطر واحد،
// الحالة الحالية هي المضغوطة، والأزرار اللي بتتغير بحسب الحالة على نفس السطر (زي أزرار أودو جنب الحالة).
// التسميات من قاموس السداد المعتمد (قرار 5 ديسمبر) — مش تسميات إنجليزية مترجمة حرفيًا.
import { useEffect, useId, useState, type ReactNode } from 'react';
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
  // عيب QA الموبايل 5 ديسمبر: 7 أزرار عرضهم 1163px جوه شاشة 390px — 7 أزرار بره الشاشة.
  // على الموبايل الأزرار بتتلم في زرار «إجراءات» واحد بيفتح شيت من تحت؛ مفيش إجراء بيطلع بره الشاشة.
  const [open, setOpen] = useState(false), actionsId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  return <div className="invoice-statusbar" data-actions={open ? 'open' : 'closed'}>
    {/* الحالات مؤشرات مش أزرار: الحالة بتتغيّر بالفعل المحاسبية المصرّح بها بس (مفيش قفز حر بين الحالات). */}
    <ol className="inv-states" aria-label="حالة الفاتورة">
      {INVOICE_STATES.map(s => <li key={s.key} className={'inv-state' + (s.key === state ? ' active' : '')}
        aria-current={s.key === state ? 'step' : undefined}>{s.label}</li>)}
    </ol>
    {children && <>
      <button type="button" className="inv-actions-toggle" aria-expanded={open} aria-controls={actionsId}
        onClick={() => setOpen(v => !v)}>{open ? 'إخفاء الإجراءات' : 'إجراءات'}</button>
      <div className="inv-state-actions" id={actionsId} role="group" aria-label="إجراءات الفاتورة">{children}</div>
    </>}
  </div>;
}

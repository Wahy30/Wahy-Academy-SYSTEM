import type { ReactNode } from 'react';

/**
 * صف سجل جوّه بانل (توحيد الكومبوننتس، ٩ ديسمبر ٢٠٢٦): `<div className="sales-row"><div>…</div>` +
 * صف إجراءات جانبي كان مكتوب بإيد في ٥ مواضع / ٤ ملفات.
 *
 * الإجراءات بتترسم في `<div className="screen-actions">` بس لما تبقى موجودة — نفس السلوك القديم
 * اللي كان بيعتمد على `writable &&` (مفيش div خالص لما مفيش إجراءات).
 */
export function RecordRow({ children, actions }: { children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="sales-row">
      <div>{children}</div>
      {actions ? <div className="screen-actions">{actions}</div> : null}
    </div>
  );
}

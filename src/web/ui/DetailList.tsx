import type { ReactNode } from 'react';

/**
 * تفاصيل مفتاح/قيمة (توحيد الكومبوننتس، ٩ ديسمبر ٢٠٢٦): `<dl className="sales-details">` +
 * `<div><dt>…</dt><dd>…</dd></div>` كان مكتوب بإيد في ٤ مواضع / ٣ ملفات.
 *
 * الحاجة اللي بيمنعها: `dt` من غير `dd` أو العكس، وقيمة على مستوى الشاشة بدل عنصر واحد.
 * الـDOM هو نفسه: `dl.sales-details > div > dt + dd`.
 */
export function DetailList({ children, className, baseClassName = 'sales-details' }: { children?: ReactNode; className?: string; baseClassName?: string }) {
  const cls = [baseClassName, className].filter(Boolean).join(' ');
  return <dl className={cls || undefined}>{children}</dl>;
}

export function DetailItem({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

import { createContext, useContext, type ReactNode } from 'react';

/**
 * تفاصيل مفتاح/قيمة (توحيد الكومبوننتس، ٩ ديسمبر ٢٠٢٦): `<dl className="sales-details">` +
 * `<div><dt>…</dt><dd>…</dd></div>` كان مكتوب بإيد في ٤ مواضع / ٣ ملفات.
 *
 * الحاجة اللي بيمنعها: `dt` من غير `dd` أو العكس، وقيمة على مستوى الشاشة بدل عنصر واحد.
 * الـDOM هو نفسه: `dl.sales-details > div > dt + dd`.
 */
/** الشكل بيتحمّل على الكومبوننت: `flat` معناها `dt`/`dd` أولاد مباشرين لـ`dl` (من غير `div` حواليهم)،
 *  للساشات اللي CSS بتاعها بيتوقع الشكل ده فكانت بتكتب قاعدة على مستوى الشاشة. الافتراضي `stacked`
 *  وده سلوك النهاردة بالحرف: `dl > div > dt + dd`. */
const DetailVariant = createContext<'stacked' | 'flat'>('stacked');

export function DetailList({ children, className, baseClassName = 'sales-details', variant = 'stacked' }: { children?: ReactNode; className?: string; baseClassName?: string; variant?: 'stacked' | 'flat' }) {
  const cls = [baseClassName, className].filter(Boolean).join(' ');
  return <dl className={cls || undefined} data-detail-variant={variant === 'flat' ? 'flat' : undefined}>
    <DetailVariant.Provider value={variant}>{children}</DetailVariant.Provider>
  </dl>;
}

export function DetailItem({ label, children }: { label: ReactNode; children?: ReactNode }) {
  if (useContext(DetailVariant) === 'flat') return <><dt>{label}</dt><dd>{children}</dd></>;
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

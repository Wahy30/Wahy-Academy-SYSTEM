import { createElement, type ReactNode } from 'react';

/**
 * صف عنوان شاشة/بانل (توحيد الكومبوننتس، ٩ ديسمبر ٢٠٢٦): العنوان + الشارات + إجراء واحد على الطرف
 * التاني. الشكل كان مكتوب بإيد في ١٠ ملفات (`<div className="screen-heading"><div><h3>…` )،
 * وكل ملف كان بيعيد ترتيب الشارات بنفسه.
 *
 * الـDOM الناتج هو نفسه اللي كان مكتوب بإيد بالحرف: `div.screen-heading > div > h3` + الشارات،
 * والإجراء بره الـ`div`. عشان كده التحويل مش بيغيّر بيكسل.
 */
export function ScreenHeading({
  title,
  badges,
  action,
  level = 3,
  className,
  hint,
  variant = 'stacked',
}: {
  title: ReactNode;
  /** شارات/حالة جنب العنوان (StatusBadge وأخواتها). */
  badges?: ReactNode;
  /** إجراء واحد على الطرف التاني — زرار مش صف إجراءات. */
  action?: ReactNode;
  level?: 2 | 3 | 4;
  className?: string;
  /** سطر تلميح تحت العنوان — للساشات اللي كانت بتكتبه بإيدها جوه نفس الصف. */
  hint?: ReactNode;
  /** `stacked` (الافتراضي) = نفس DOM النهاردة: `div > div > h3` والشارات جوه الـ`div` الداخلي.
   *  `flat` = `h3` والشارات أولاد مباشرين للصف — للساشات اللي CSS بتاعها بيتوقع كده. */
  variant?: 'stacked' | 'flat';
}) {
  const heading = createElement('h' + level, null, title);
  const cls = className ? `screen-heading ${className}` : 'screen-heading';
  if (variant === 'flat') {
    return <div className={cls} data-heading-variant="flat">{heading}{badges}{hint ? <p className="hint">{hint}</p> : null}{action}</div>;
  }
  return (
    <div className={cls}>
      <div>
        {heading}
        {badges}
        {hint ? <p className="hint">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

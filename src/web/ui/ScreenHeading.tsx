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
}: {
  title: ReactNode;
  /** شارات/حالة جنب العنوان (StatusBadge وأخواتها). */
  badges?: ReactNode;
  /** إجراء واحد على الطرف التاني — زرار مش صف إجراءات. */
  action?: ReactNode;
  level?: 2 | 3 | 4;
  className?: string;
}) {
  return (
    <div className={className ? `screen-heading ${className}` : 'screen-heading'}>
      <div>
        {createElement('h' + level, null, title)}
        {badges}
      </div>
      {action}
    </div>
  );
}

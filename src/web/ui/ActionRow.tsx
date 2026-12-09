import type { ReactNode } from 'react';

/**
 * صف إجراءات واحد (توحيد الكومبوننتس، ٩ ديسمبر ٢٠٢٦): `<div className="screen-actions">` كان مكتوب
 * بإيد في ٧٠ موضع / ٤٥ ملف. الشكل (فليكس + wrap + المسافة) لسه في `styles.css` زي ما هو — الكومبوننت
 * هو اللي بيمسك المكان اللي بيتكتب فيه، فلما الشكل يتحرك يتحرك من هنا بدل ٧٠ موضع.
 *
 * `className` للتخطيط المحلي بس (مثال `.price-table .screen-actions`)، ممنوع تنسيق شكل من الشاشة.
 */
export function ActionRow({ children, className }: { children?: ReactNode; className?: string }) {
  return <div className={className ? `screen-actions ${className}` : 'screen-actions'}>{children}</div>;
}

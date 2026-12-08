import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import './actions.css';

/**
 * `LinkButton` — الكومبوننت الواحد لزرار التنقل وزرار الإجراء (قرار المالك ٨ ديسمبر ٢٠٢٦).
 *
 * `href` موجود = `<a>` (تنقل) · مفيش = `<button>` (إجراء). الفرق بين اللينك والزرار فرق دلالي حقيقي،
 * والوسم بيتحدد من الداتا نفسها — مفيش نسختين شكليًا.
 *
 * الشكل: `.link` هي القاعدة الوحيدة، وكل شكل سياقي بيتـمرّر عبر `className` (زي `row-link` في الجداول،
 * `billing-invoice-link`، `perm-roles-toggle`) — الشرط ده هو اللي بيخلّي التحويل بلا تغيير شكلي.
 */
export type LinkButtonProps = {
  children: ReactNode;
  /** موجود = تنقل (`<a>`) · مش موجود = إجراء (`<button>`). */
  href?: string;
  className?: string;
  type?: 'button' | 'submit';
  disabled?: boolean;
  title?: string;
  onClick?: (event: ReactMouseEvent<HTMLElement>) => void;
  'aria-label'?: string;
  'aria-expanded'?: boolean;
  'aria-pressed'?: boolean;
  'aria-controls'?: string;
  'data-id'?: string | number;
  target?: string;
  rel?: string;
  /** خصائص `data-*` إضافية على العنصر (زي `data-chart-toggle`) — بتتمرّر زي ما هي. */
  data?: Record<string, string | number | boolean | undefined>;
};

export function LinkButton({ children, href, className, type = 'button', disabled, title, onClick, target, rel, data, ...aria }: LinkButtonProps) {
  const cls = 'link' + (className ? ' ' + className : '');
  if (href !== undefined)
    return <a className={cls} href={href} title={title} onClick={onClick} target={target} rel={rel}
      aria-label={aria['aria-label']} aria-expanded={aria['aria-expanded']} aria-pressed={aria['aria-pressed']}
      aria-controls={aria['aria-controls']} data-id={aria['data-id']} {...data}>{children}</a>;
  return <button className={cls} type={type} disabled={disabled} title={title} onClick={onClick}
    aria-label={aria['aria-label']} aria-expanded={aria['aria-expanded']} aria-pressed={aria['aria-pressed']}
    aria-controls={aria['aria-controls']} data-id={aria['data-id']} {...data}>{children}</button>;
}

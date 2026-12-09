import type { ReactNode } from 'react';
import './form-section.css';

/**
 * قسم فورم واحد لكل الشاشات: `<fieldset>` + `<legend>` بشكل واحد من التوكنز.
 *
 * كان كل فورم في السيستم بيكتب `<fieldset><legend>` بإيده (٣٥ موضع في ٢٣ ملف)، وكل شاشة كانت
 * بتعيد تنسيقه من برّه (`.billing-form fieldset`، `.config-form fieldset` …). الشاشة بتحدد
 * التخطيط جوّاه بس (`.billing-fields` وأخواتها)، والشكل من هنا.
 */
export function FormSection({
  legend,
  children,
  disabled,
  className,
  id,
  variant,
  'aria-label': ariaLabel,
}: {
  legend?: ReactNode;
  /** boxed (الافتراضي): إطار وخلفية وحشو من التوكنز. plain: حاوية شبكة بس — للشاشات اللي شكلها
   *  قايم على مسافات من غير إطار (الفاتورة). الشكل في الكومبوننت، والشاشة مش بتعيد تنسيقه. */
  variant?: 'boxed' | 'plain';
  children: ReactNode;
  disabled?: boolean;
  /** كلاسات تخطيط محلي بس — ممنوع أي تنسيق للشكل من الشاشة. */
  className?: string;
  id?: string;
  'aria-label'?: string;
}) {
  return (
    <fieldset
      id={id}
      className={className ? `wahy-form-section ${className}` : 'wahy-form-section'}
      data-variant={variant === 'plain' ? 'plain' : undefined}
      disabled={disabled}
      aria-label={ariaLabel}
    >
      {legend !== undefined && legend !== null && legend !== '' ? (
        <legend className="wahy-form-section-legend">{legend}</legend>
      ) : null}
      {children}
    </fieldset>
  );
}

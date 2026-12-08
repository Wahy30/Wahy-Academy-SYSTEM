import { useId, type ReactNode } from 'react';
import './form.css';

export type FormFieldProps = {
  label: ReactNode; children: ReactNode; htmlFor?: string; required?: boolean; help?: ReactNode; error?: ReactNode;
  /** الليبل يفضل في شجرة الوصول وميتقراش بالعين — للحقل اللي عنوان العمود هو ليبلّه الحقيقي (خلية جدول). */
  labelHidden?: boolean;
};

/** Layout and messages only; native validation, value and aria-invalid remain on the supplied control. */
export function FormField({ label, children, htmlFor, required, help, error, labelHidden }: FormFieldProps) {
  const labelId = useId(), helpId = (htmlFor || labelId) + '-help', errorId = (htmlFor || labelId) + '-error';
  const description = [help != null ? helpId : null, error != null ? errorId : null].filter(Boolean).join(' ') || undefined;
  const caption = <>{label}{required && <span className="wahy-form-field-required" aria-hidden="true">{'\u00a0*'}</span>}</>;
  // الليبل المخفي بصريًا بيفضل في DOM وبيفضل بيسمّي الحقل؛ الإخفاء بصري بس — مش `display:none`.
  const labelClass = labelHidden ? 'wahy-form-field-label wahy-form-field-label-hidden' : 'wahy-form-field-label';
  return <div className="wahy-form-field" role={htmlFor ? undefined : 'group'} aria-labelledby={htmlFor ? undefined : labelId} aria-describedby={htmlFor ? undefined : description}>
    {htmlFor ? <label className={labelClass} htmlFor={htmlFor}>{caption}</label> : <span className={labelClass} id={labelId}>{caption}</span>}
    <div className="wahy-form-field-value">{children}
      {help != null && <div className="wahy-form-field-help" id={helpId}>{help}</div>}
      {error != null && <div className="wahy-form-field-error" id={errorId}>{error}</div>}
    </div>
  </div>;
}

import { useId, type ReactNode } from 'react';
import './form.css';

export type FormFieldProps = {
  /** الليبل الظاهر. اختياري **بس** لما الحقل نفسه عنده `aria-label` (زي حقل جوه خلية جدول ليبلها بره). */
  label?: ReactNode;
  /** كلاس إضافي على غلاف الحقل — لتخطيط الشاشة (زي خلية عريضة في شبكة فورم). */
  className?: string;
  children: ReactNode;
  htmlFor?: string;
  required?: boolean;
  help?: ReactNode;
  error?: ReactNode;
  /** الليبل يفضل في شجرة الوصول وميتقراش بالعين — للحقل اللي عنوان العمود هو ليبلّه الحقيقي (خلية جدول). */
  labelHidden?: boolean;
};

/**
 * Layout and messages only; native validation, value and aria-invalid remain on the supplied control.
 * ٨ ديسمبر ٢٠٢٦: الليبل بقى اختياري — لما يغيب بنشيل عنصر الليبل بالكامل (مش ليبل فاضي)
 * والعمود بيتحوّل لعمود واحد بـ`data-no-label`، عشان الحقل ما يقعش في عمود الليبل الغايب.
 */
export function FormField({ label, children, htmlFor, required, help, error, labelHidden, className }: FormFieldProps) {
  const labelId = useId(), helpId = (htmlFor || labelId) + '-help', errorId = (htmlFor || labelId) + '-error';
  const description = [help != null ? helpId : null, error != null ? errorId : null].filter(Boolean).join(' ') || undefined;
  const hasLabel = label != null && label !== '';
  const caption = <>{label}{hasLabel && required && <span className="wahy-form-field-required" aria-hidden="true">{'\u00a0*'}</span>}</>;
  // الليبل المخفي بصريًا بيفضل في DOM وبيفضل بيسمّي الحقل؛ الإخفاء بصري بس — مش `display:none`.
  const labelClass = labelHidden ? 'wahy-form-field-label wahy-form-field-label-hidden' : 'wahy-form-field-label';
  const group = hasLabel && !htmlFor;
  return <div className={className ? `wahy-form-field ${className}` : 'wahy-form-field'} data-no-label={hasLabel ? undefined : ''} role={group ? 'group' : undefined} aria-labelledby={group ? labelId : undefined} aria-describedby={group ? description : undefined}>
    {hasLabel ? (htmlFor ? <label className={labelClass} htmlFor={htmlFor}>{caption}</label> : <span className={labelClass} id={labelId}>{caption}</span>) : null}
    <div className="wahy-form-field-value">{children}
      {help != null && <div className="wahy-form-field-help" id={helpId}>{help}</div>}
      {error != null && <div className="wahy-form-field-error" id={errorId}>{error}</div>}
    </div>
  </div>;
}

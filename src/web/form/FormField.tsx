import { useId, type ReactNode } from 'react';
import './form.css';

export type FormFieldProps = { label: ReactNode; children: ReactNode; htmlFor?: string; required?: boolean; help?: ReactNode; error?: ReactNode };

/** Layout and messages only; native validation, value and aria-invalid remain on the supplied control. */
export function FormField({ label, children, htmlFor, required, help, error }: FormFieldProps) {
  const labelId = useId(), helpId = (htmlFor || labelId) + '-help', errorId = (htmlFor || labelId) + '-error';
  const description = [help != null ? helpId : null, error != null ? errorId : null].filter(Boolean).join(' ') || undefined;
  const caption = <>{label}{required && <span className="wahy-form-field-required" aria-hidden="true">{'\u00a0*'}</span>}</>;
  return <div className="wahy-form-field" role={htmlFor ? undefined : 'group'} aria-labelledby={htmlFor ? undefined : labelId} aria-describedby={htmlFor ? undefined : description}>
    {htmlFor ? <label className="wahy-form-field-label" htmlFor={htmlFor}>{caption}</label> : <span className="wahy-form-field-label" id={labelId}>{caption}</span>}
    <div className="wahy-form-field-value">{children}
      {help != null && <div className="wahy-form-field-help" id={helpId}>{help}</div>}
      {error != null && <div className="wahy-form-field-error" id={errorId}>{error}</div>}
    </div>
  </div>;
}

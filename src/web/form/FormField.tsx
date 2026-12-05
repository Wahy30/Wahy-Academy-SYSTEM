import { useId, type ReactNode } from 'react';
import './form.css';

export type FormFieldProps = { label: ReactNode; children: ReactNode; htmlFor?: string; required?: boolean; help?: ReactNode; error?: ReactNode };

/** Layout and messages only; native validation, value and aria-invalid remain on the supplied control. */
export function FormField({ label, children, htmlFor, required, help, error }: FormFieldProps) {
  const labelId = useId();
  const caption = <>{label}{required && <span className="wahy-form-field-required" aria-hidden="true"> *</span>}</>;
  return <div className="wahy-form-field" role={htmlFor ? undefined : 'group'} aria-labelledby={htmlFor ? undefined : labelId}>
    {htmlFor ? <label className="wahy-form-field-label" htmlFor={htmlFor}>{caption}</label> : <span className="wahy-form-field-label" id={labelId}>{caption}</span>}
    <div className="wahy-form-field-value">{children}
      {help != null && <div className="wahy-form-field-help" id={htmlFor ? htmlFor + '-help' : undefined}>{help}</div>}
      {error != null && <div className="wahy-form-field-error" id={htmlFor ? htmlFor + '-error' : undefined}>{error}</div>}
    </div>
  </div>;
}

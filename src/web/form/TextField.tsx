import { useId, type ReactNode } from 'react';
import { FormField } from './FormField';
import './form.css';

export type TextFieldProps = {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  name?: string;
  type?: 'text' | 'number' | 'email' | 'tel' | 'search' | 'password';
  inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'email' | 'search' | 'url';
  placeholder?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  /** أقل عدد حروف يقبله المتصفح (`minLength`) — التحقق الأصلي، مفيش تحقق خاص في الحقل. */
  minLength?: number;
  /** نمط التحقق الأصلي للمتصفح (`pattern`) — الحقل بيمرّره للمتصفح ومش بيعمل تحقق خاص بيه. */
  pattern?: string;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  autoComplete?: string;
  help?: ReactNode;
  error?: ReactNode;
  /** سبب التعطيل: نص ظاهر + موصول بالحقل بـ`aria-describedby`. */
  reason?: string | null;
  /** اسم لقارئ الشاشة لما الليبل الظاهر مش كفاية (حقل جوه خلية جدول). */
  ariaLabel?: string;
  /** الليبل يفضل مقروء لقارئ الشاشة وميتعرضش — للحقل اللي عنوان عمود الجدول هو ليبلّه. */
  labelHidden?: boolean;
  onBlur?: () => void;
};

/**
 * حقل نص مشترك (Layer 2). **غلاف حوالى `FormField`** — الليبل و`htmlFor` والتلميح والخطأ ملكه،
 * والحقل هنا بيملك `<input>` والوصف بتاعه بس. مفيش منطق تحقق مكرر: `invalid` جاي من الشاشة.
 */
export function TextField({ label, value, onChange, id, name, type = 'text', inputMode, placeholder, dir, required, disabled, readOnly, invalid, autoFocus, maxLength, minLength, pattern, min, max, step, autoComplete, help, error, reason, ariaLabel, labelHidden, onBlur }: TextFieldProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  const reasonId = fieldId + '-reason';
  // نفس معرّفات `FormField` (بيبنيها من htmlFor) — الحقل بيعيد استخدامها بدل ما يعمل وصف تاني.
  const describedBy = [reason ? reasonId : null, help != null ? fieldId + '-help' : null, error != null ? fieldId + '-error' : null].filter(Boolean).join(' ') || undefined;
  return <FormField label={label} htmlFor={fieldId} required={required} help={help} error={error} labelHidden={labelHidden}>
    <input id={fieldId} name={name} type={type} inputMode={inputMode} value={value} placeholder={placeholder} dir={dir}
      required={required} disabled={disabled} readOnly={readOnly} autoFocus={autoFocus} maxLength={maxLength} minLength={minLength} pattern={pattern}
      min={min} max={max} step={step} autoComplete={autoComplete} aria-label={ariaLabel}
      aria-invalid={invalid || error != null ? true : undefined} aria-describedby={describedBy}
      onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />
    {reason && <span className="hint" id={reasonId}>{reason}</span>}
  </FormField>;
}

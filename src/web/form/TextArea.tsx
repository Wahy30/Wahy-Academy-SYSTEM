import { useId, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type Ref } from 'react';
import { FormField } from './FormField';
import './form.css';

/** نفس قاعدة `TextField`: `label` ظاهر أو `ariaLabel` — وواحد منهم على الأقل إلزامي. */
type TextAreaName = { label: ReactNode; ariaLabel?: string } | { label?: undefined; ariaLabel: string };

type TextAreaBase = {
  value: string;
  id?: string;
  name?: string;
  /** كلاس إضافي على غلاف الحقل — لتخطيط الشاشة، مش لتغيير شكل الحقل. */
  className?: string;
  rows?: number;
  placeholder?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  minLength?: number;
  autoComplete?: string;
  help?: ReactNode;
  error?: ReactNode;
  /** سبب التعطيل: نص ظاهر + موصول بالحقل بـ`aria-describedby`. */
  reason?: string | null;
  /** معرّف نص موجود بره الحقل بيتوصل بالحقل بـ`aria-describedby` — نفس `describedBy` في `LabelSelect`. */
  describedBy?: string;
  onBlur?: () => void;
  /** لوحة المفاتيح على الحقل نفسه — كومبوزر بيبعت بـEnter و`Shift+Enter` سطر جديد. */
  onKeyDown?: (e: ReactKeyboardEvent<HTMLTextAreaElement>) => void;
  /** مرجع مباشر على `<textarea>` نفسه — للفوكس على الحقل الغلط عند الخطأ. */
  inputRef?: Ref<HTMLTextAreaElement>;
};

/** حقل قراءة: مفيش `onChange`، وتمريره مع `readOnly` مرفوض في الـtypes (زي `TextField`). */
type ReadOnlyTextAreaProps = TextAreaBase & TextAreaName & { readOnly: true; onChange?: never };

/** الحقل العادي: `onChange` إلزامي. */
type EditableTextAreaProps = TextAreaBase & TextAreaName & { readOnly?: false; onChange: (value: string) => void };

export type TextAreaProps = ReadOnlyTextAreaProps | EditableTextAreaProps;

/**
 * حقل نص طويل مشترك (Layer 2) — نفس شكل `TextField` بالظبط: ليبل/`ariaLabel`، تلميح، خطأ، سبب تعطيل موصول،
 * ونفس حالة `readOnly`. الحاجة الوحيدة المختلفة إنه `<textarea>` بـ`rows`.
 */
export function TextArea({ label, ariaLabel, value, onChange, id, name, rows = 4, placeholder, dir, required, disabled, readOnly, invalid, autoFocus, maxLength, minLength, autoComplete, help, error, reason, describedBy: externalDescribedBy, className, onBlur, onKeyDown, inputRef }: TextAreaProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  const reasonId = fieldId + '-reason';
  const describedBy = [externalDescribedBy ?? null, reason ? reasonId : null, help != null ? fieldId + '-help' : null, error != null ? fieldId + '-error' : null].filter(Boolean).join(' ') || undefined;
  return <FormField label={label} htmlFor={fieldId} required={required} help={help} error={error} className={className}>
    <textarea id={fieldId} name={name} rows={rows} value={value} placeholder={placeholder} dir={dir}
      required={required} disabled={disabled} readOnly={readOnly} autoFocus={autoFocus} maxLength={maxLength} minLength={minLength}
      autoComplete={autoComplete} aria-label={ariaLabel} ref={inputRef}
      aria-invalid={invalid || error != null ? true : undefined} aria-describedby={describedBy}
      onChange={(e) => onChange?.(e.target.value)} onBlur={onBlur} onKeyDown={onKeyDown} />
    {reason && <span className="hint" id={reasonId}>{reason}</span>}
  </FormField>;
}

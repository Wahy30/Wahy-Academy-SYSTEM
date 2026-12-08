import { useId, type ReactNode } from 'react';
import { FormField } from './FormField';
import './form.css';

/** خيار واحد: `value` مفتاح المجال، و`label` اللي الموظف بيقراه — نفس شكل `FilterSelect`. */
export type RadioOption = { value: string; label: string };

export type RadioFieldProps = {
  /** عنوان المجموعة — `FormField` هو اللي بيملك الليبل والنجمة والوصف، مش الحقل. */
  label: ReactNode;
  /** اسم واحد لكل الراديوهات في المجموعة — التنقل بالأسهم سلوك المتصفح الأصلي. */
  name: string;
  value: string;
  options: readonly RadioOption[];
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
  /** سبب التعطيل: نص ظاهر وموصول بكل راديوهات المجموعة بـ`aria-describedby` — مش `title` بس. */
  reason?: string | null;
  help?: ReactNode;
  error?: ReactNode;
  id?: string;
  /** كلاس إضافي على غلاف الحقل — تخطيط الشاشة (زي عمود في شبكة فلاتر)، مش تغيير شكل الحقل. */
  className?: string;
};

/**
 * حقل الراديو المشترك (Layer 2 — حقل فورم، مش كومبوننت عرض).
 * بيتبني على `FormField` زي باقي حقول الفورم: الليبل والنجمة والمساعدة والخطأ ملكه.
 * اللي هنا: مجموعة `<input type="radio">` أصلية، سبب تعطيل مقروء، وهدف لمس ٤٤px على أجهزة اللمس.
 */
export function RadioField({ label, name, value, options, onChange, required, disabled, reason, help, error, id, className }: RadioFieldProps) {
  const auto = useId();
  const groupId = id ?? auto;
  const reasonId = groupId + '-reason';
  return <div className={className ? `wahy-radio-field ${className}` : 'wahy-radio-field'} data-wahy-field="radio" data-disabled={disabled || undefined}>
    <FormField label={label} required={required} help={help} error={error}>
      <div className="wahy-radio-field-options">
        {options.map((o, i) => <label className="wahy-radio-field-label" key={o.value} data-value={o.value}>
          <input id={groupId + '-' + i} type="radio" name={name} value={o.value} checked={value === o.value}
            disabled={disabled} aria-describedby={reason ? reasonId : undefined}
            onChange={() => onChange(o.value)} />
          <span className="wahy-radio-field-text">{o.label}</span>
        </label>)}
      </div>
      {reason && <span className="wahy-radio-field-reason wahy-form-field-help" id={reasonId}>{reason}</span>}
    </FormField>
  </div>;
}

import { useId } from 'react';
import './form.css';

export type CheckFieldProps = {
  /** إلزامي: الاسم اللي قارئ الشاشة بيقوله. الشاشة بتمرر «الدور — الصلاحية»، مش «إعادة تعيين» ٥٤ مرة. */
  ariaLabel: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** النص الظاهر جنب المربع (اختياري — ممكن يكون المربع جوه خلية جدول بلا نص). */
  label?: React.ReactNode;
  help?: React.ReactNode;
  error?: React.ReactNode;
  /** سبب التعطيل: بيتعرض كنص **وبيتوصل بالحقل بـ`aria-describedby`** — مش `title` بس. */
  reason?: string | null;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  name?: string;
  /**
   * `block` (الافتراضي) = المربع فوق والنص والسبب تحته: صح في الفورم.
   * `inline` = المربع والنص في سطر واحد، والسبب سطر تحته — لخلايا الجداول الكثيفة.
   * **مش تصغير هدف اللمس**: الليبل بيفضل ٤٤px، اللي بيتغيّر هو الترتيب (أفقي بدل رأسي).
   */
  layout?: 'block' | 'inline';
};

/**
 * حقل الـcheckbox المشترك (Layer 2 — حقل فورم، مش كومبوننت عرض).
 * بيجمع اللي كان مبعتر في ٣ عائلات كلاسات شاشة (`.sales-check` · `.import-check` · `.invoice-choice`):
 * ليبل واحد، هدف لمس ٤٤px، اسم لقارئ الشاشة، وسبب تعطيل موصول.
 */
export function CheckField({ ariaLabel, checked, onChange, label, help, error, reason, disabled, invalid, id, name, layout = 'block' }: CheckFieldProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  const helpId = fieldId + '-help', errorId = fieldId + '-error', reasonId = fieldId + '-reason';
  const describedBy = [reason ? reasonId : null, help != null ? helpId : null, error != null ? errorId : null].filter(Boolean).join(' ') || undefined;
  return <div className="wahy-check-field" data-layout={layout} data-disabled={disabled || undefined}>
    <label className="wahy-check-field-label" htmlFor={fieldId}>
      <input id={fieldId} name={name} type="checkbox" checked={checked} disabled={disabled} aria-label={ariaLabel}
        aria-invalid={invalid || error != null ? true : undefined} aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.checked)} />
      {label != null && <span className="wahy-check-field-text">{label}</span>}
    </label>
    {reason && <span className="wahy-check-field-reason" id={reasonId}>{reason}</span>}
    {help != null && <span className="wahy-form-field-help" id={helpId}>{help}</span>}
    {error != null && <span className="wahy-form-field-error" id={errorId}>{error}</span>}
  </div>;
}

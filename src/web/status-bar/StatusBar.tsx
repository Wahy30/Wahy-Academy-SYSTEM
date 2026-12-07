import type { ReactNode } from 'react';
import './status-bar.css';

/**
 * شريط الحالة بشكل أودو 14 (طلب المالك 7 ديسمبر 2026، مرجع: odoo14_statusbar_reference-a091cea9.md).
 *
 * عرض بس: بياخد الحالات والحالية و`onSelect`، ومبيعرفش حاجة عن الصلاحيات ولا `allowed` ولا `reason`.
 * القرار (مين يقدر يغيّر الحالة) ملك السيرفر والزراير (ReasonedButton/ActionButton)، فده مش كومبوننت أزرار تالت.
 *
 * من المرجع بالحرف:
 * - الترتيب: الحالات بتترسم **معكوسة** — أول حالة في القايمة تبقى آخر زر في الـDOM (FieldStatus.content).
 * - الحاوية `.o_form_statusbar` جواها `.o_statusbar_status` بـ`flex-flow: row-reverse wrap-reverse`.
 * - الحالية: `btn o_arrow_button btn-primary disabled` + `aria-current="step"` + `aria-checked="true"`.
 * - غير الحالية: `btn-secondary`، ومعاها `disabled` لو مش قابلة للضغط.
 */
export type StatusState = { key: string; label: ReactNode };

export type StatusBarProps = {
  /** الحالات بالترتيب المنطقي: الأقدم الأول، الأحدث الآخر (زي أودو). */
  states: readonly StatusState[];
  /** مفتاح الحالة الحالية. */
  current: string;
  /** لو موجود، الحالات غير الحالية بتبقى قابلة للضغط. */
  onSelect?: (key: string) => void;
  /** يقفل الضغط على كل الحالات (مثلاً وطلب شغّال). */
  disabled?: boolean;
  /** اسم المجموعة لقارئ الشاشة. */
  label?: string;
};

export function StatusBar({ states, current, onSelect, disabled = false, label = 'حالة السجل' }: StatusBarProps) {
  const clickable = !disabled && typeof onSelect === 'function';
  // reverse(): أول القايمة آخر الـDOM — نفس `selection_unfolded.reverse()` في أودو.
  const ordered = [...states].reverse();
  return (
    <div className="o_form_statusbar">
      <div className="o_statusbar_status" role="radiogroup" aria-label={label}>
        {ordered.map((state) => {
          const isCurrent = state.key === current;
          const canClick = clickable && !isCurrent;
          // قرار المالك 7 ديسمبر 2026 (قياس بالبكسل على الستيدج): ممنوع `btn-secondary`/`btn-primary` هنا —
          // `.btn-secondary` بتاعتنا لونها أخضر البراند (مش أبيض زي Bootstrap/أودو)، فكانت بتخلي «مسودة»
          // أبرز من الحالة الحالية. الشريط بقى بكلاساته الخاصة، وألوانه في status-bar.css صريحة.
          const className = 'o_arrow_button ' + (isCurrent ? 'is-current disabled' : 'is-other' + (canClick ? '' : ' disabled'));
          const name = typeof state.label === 'string' ? state.label : String(state.key);
          const ariaLabel = isCurrent ? `${name} — الحالة الحالية` : canClick ? `غيّر الحالة إلى ${name}` : `${name} — مش الحالة الحالية`;
          return (
            <button
              key={state.key}
              type="button"
              className={className}
              data-value={state.key}
              role="radio"
              aria-checked={isCurrent}
              aria-current={isCurrent ? 'step' : undefined}
              aria-label={ariaLabel}
              title={ariaLabel}
              disabled={!canClick}
              onClick={canClick ? () => onSelect?.(state.key) : undefined}
            >
              {state.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

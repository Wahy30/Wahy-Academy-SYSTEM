import type { ReactNode } from 'react';
import type { BadgeTone } from '../status/tones';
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

type SelectableStatusBarProps = {
  mode?: 'selectable';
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

export type StatusBarProps = SelectableStatusBarProps | {
  mode: 'progress';
  states: readonly StatusState[];
  current: string;
  label?: string;
  tone?: BadgeTone;
  onSelect?: never;
  disabled?: never;
};

/** Owns status indicators. The form header owns workflow actions and layout.
 * Passive progress is a list, never an interactive radio group. The existing
 * selectable presentation remains compatible with its Odoo 14 contract.
 */
export function StatusBar(props: StatusBarProps) {
  const { states, current, label = 'حالة السجل' } = props;
  const items = states.map(state => ({ ...state, isCurrent: state.key === current }));
  if (props.mode === 'progress') {
    return <ol className="wahy-form-states" aria-label={label}>
      {items.map(state => <li key={state.key} className={'wahy-form-state' + (state.isCurrent ? ' active' : '')} data-tone={state.isCurrent ? props.tone : undefined} aria-current={state.isCurrent ? 'step' : undefined}>{state.label}</li>)}
    </ol>;
  }
  const { onSelect, disabled = false } = props;
  const clickable = !disabled && typeof onSelect === 'function';
  const ordered = [...items].reverse();
  return (
    <div className="o_form_statusbar">
      <div className="o_statusbar_status" role="radiogroup" aria-label={label}>
        {ordered.map((state) => {
          const isCurrent = state.isCurrent;
          const canClick = clickable && !isCurrent;
          const className = 'btn o_arrow_button ' + (isCurrent ? 'btn-primary disabled' : 'btn-secondary' + (canClick ? '' : ' disabled'));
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

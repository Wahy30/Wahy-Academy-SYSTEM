import { Children, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import './statusbar.css';

export type FormStatusStep<K extends string> = { key: K; label: ReactNode };
export type FormStatusbarProps<K extends string> = { states: readonly FormStatusStep<K>[]; activeKey: K; statusLabel: string; actionsLabel: string; children?: ReactNode };

/** Presentation only: steps are read-only indicators; the feature owns workflow and all permitted actions. */
export function FormStatusbar<K extends string>({ states, activeKey, statusLabel, actionsLabel, children }: FormStatusbarProps<K>) {
  const [open, setOpen] = useState(false), actionsId = useId(), toggle = useRef<HTMLButtonElement>(null);
  const hasActions = Children.toArray(children).length > 0, expanded = open && hasActions;
  useEffect(() => { if (!hasActions) setOpen(false); }, [hasActions]);
  useEffect(() => {
    if (!expanded) return;
    const doc = toggle.current?.ownerDocument; if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Escape جوه حوار فتحه إجراء (معاينة، تأكيد) بيقفل الحوار بس: لو قفلنا القايمة كمان الزرار اللي فتح الحوار بيستخبى والتركيز بيضيع للقايمة الجانبية (G-02، عرض 390).
      const inActions = !!doc.getElementById(actionsId)?.contains(doc.activeElement), onToggle = doc.activeElement === toggle.current;
      if (!inActions && !onToggle && doc.activeElement?.closest('dialog[open]')) return;
      setOpen(false);
      if (toggle.current?.getClientRects().length && inActions) toggle.current.focus();
    };
    doc.addEventListener('keydown', onKey);
    return () => doc.removeEventListener('keydown', onKey);
  }, [expanded, actionsId]);
  return <div className="wahy-form-statusbar" data-actions={expanded ? 'open' : 'closed'}>
    <ol className="wahy-form-states" aria-label={statusLabel}>
      {states.map(s => <li key={s.key} className={'wahy-form-state' + (s.key === activeKey ? ' active' : '')} aria-current={s.key === activeKey ? 'step' : undefined}>{s.label}</li>)}
    </ol>
    {hasActions && <>
      <button ref={toggle} type="button" className="wahy-form-actions-toggle" aria-expanded={expanded} aria-controls={actionsId} onClick={() => setOpen(v => !v)}>{expanded ? 'إخفاء الإجراءات' : 'إجراءات'}</button>
      <div className="wahy-form-state-actions" id={actionsId} role="group" aria-label={actionsLabel}>{children}</div>
    </>}
  </div>;
}

import { ActionButton } from '../ui/actions/ActionButton';
import { controlPanelLabels as text } from '../labels';
import type { ViewMode } from './types';

/**
 * مفتاح العرض (قايمة/شبكة) — كومبوننت مستقل بقرار أحمد 7 ديسمبر 2026: بيتاخد لوحده في أي شاشة،
 * وبيتجمّع مع `Pager` في `ListBar`. مفيش نسخة يدوية تانية في أي شاشة.
 * الشكل من أودو: زراير أيقونات (مفيش نص جوه الزرار)، والاسم العربي في aria-label وtitle.
 */
export type ViewToggleProps = { mode: ViewMode; available?: readonly ViewMode[]; onChange: (mode: ViewMode) => void };
const VIEW_ORDER: readonly ViewMode[] = ['list', 'kanban', 'form'];
const ICONS: Partial<Record<ViewMode, string>> = { kanban: 'wahy-view-cards', form: 'wahy-view-form' };

export function ViewToggle({ mode, available, onChange }: ViewToggleProps) {
  const choices = VIEW_ORDER.filter(value => (available ?? (['list', 'kanban'] as readonly ViewMode[])).includes(value));
  if (choices.length < 2) return null;
  return <nav className="o_cp_switch_buttons btn-group d-print-none" aria-label={text.view}>
    {choices.map(choice => <ActionButton shape="legacy" reasonVisible={false} key={choice} className={'btn btn-secondary o_switch_view' + (choice === mode ? ' active' : '')} ariaPressed={choice === mode} ariaLabel={text.views[choice]} title={text.views[choice]} onClick={() => { if (choice !== mode) onChange(choice); }} label={<><span className={'oi-fw ' + (ICONS[choice] ?? 'wahy-view-list')} aria-hidden="true" /></>} />)}
  </nav>;
}

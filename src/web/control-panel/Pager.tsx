import { ActionButton, NumRange } from '../ui';
import { DisabledReason, reasonAttrs } from '../ui/disabled-reason';
import { useId, type ReactNode } from 'react';
import { controlPanelLabels as text } from '../labels';
import type { PagerInfo, RecordNavigation } from './types';

/**
 * الترقيم الواحد في السيستم (قرار 7 ديسمبر 2026 بعد ملاحظة أحمد): شكل واحد لكل شاشة —
 * زرارين مربّعين `‹ ›` والنص في النص. الفرق بين cursor و offset في **مصدر البيانات** بس،
 * مش في العرض: الكومبوننت بياخد «السابق/التالي/النص» ومش بيعرف ولا بيهمّه إزاي الترقيم شغال.
 * ممنوع أي شاشة ترسم ترقيم بنفسها أو تعمل غلاف بشكل تاني.
 */
export type PagerProps = {
  /** النص اللي في النص: «١-٨٠ من ٢٣١» في الترقيم بالمدى، أو «صفحة ٣» لو الإجمالي مش معروف. */
  label: ReactNode;
  kind?: 'record';
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  prevReason?: string | null;
  nextReason?: string | null;
  note?: string;
  /** بيكر/استيراد ملهوش رجوع: السهم الأول بيتشال بدل ما يبقى ميت. */
  showPrevious?: boolean;
};

export function Pager({ label, kind, canPrev, canNext, onPrev, onNext, prevReason, nextReason, note, showPrevious = true }: PagerProps) {
  const previousId = useId(), nextId = useId();
  return <nav className="control-panel-pager" aria-label={kind === 'record' ? text.recordPagination : text.pagination}>
    {showPrevious && <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!canPrev) }} className="secondary control-panel-previous" ariaLabel={kind === 'record' ? text.previousRecord : text.previous} {...reasonAttrs(prevReason ?? null, previousId)} onClick={() => { if (canPrev) onPrev(); }} label={<><span aria-hidden="true" /></>} />}
    <span className="wahy-odoo-range" dir="rtl">{label}</span>
    <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!canNext) }} className="secondary control-panel-next" ariaLabel={kind === 'record' ? text.nextRecord : text.next} {...reasonAttrs(nextReason ?? null, nextId)} onClick={() => { if (canNext) onNext(); }} label={<><span aria-hidden="true" /></>} />
    {note && <span className="wahy-odoo-pager-note">{note}</span>}
    {prevReason && <DisabledReason id={previousId}>{prevReason}</DisabledReason>}
    {nextReason && <DisabledReason id={nextId}>{nextReason}</DisabledReason>}
  </nav>;
}

/** نص المدى «١-٨٠ من ٢٣١» — مكان واحد بيرسمه، سواء الترقيم بالـoffset أو بالـcursor. */
export function rangeText(from: number, to: number, total?: number): ReactNode {
  return total === 0 ? <>{text.noResults}</> : <NumRange from={from} to={to} total={total} separator={text.rangeSeparator} />;
}

/** نص المدى للترقيم بالـoffset — مصدره `PagerInfo` اللي الشاشة بتبنيه من إجماليها. */
export function rangeLabel(pager: PagerInfo): ReactNode {
  return rangeText(pager.from, pager.to, pager.total);
}

/** الترقيم بالـoffset (الشاشات اللي بتحسب من/إلى/إجمالي) على نفس الكومبوننت. */
export function pagerPropsFromInfo(pager: PagerInfo): PagerProps {
  return { label: rangeLabel(pager), canPrev: pager.canPrev, canNext: pager.canNext, onPrev: pager.onPrev, onNext: pager.onNext, prevReason: pager.prevReason, nextReason: pager.nextReason, note: pager.note };
}

/** الترقيم بالـcursor على نفس الكومبوننت. */
export type CursorPagerInput = {
  count: number; next: string | null; onBack: () => void; onNext: (cursor: string) => void; label?: ReactNode;
  /**
   * المدى اللي الشاشة عارفاه من السيرفر (offset الصفحة الحالية + عدد صفوفها + الإجمالي).
   * وجوده بيخلي النص «١-٨٠ من ٢٣١» زي أي قايمة تانية؛ غيابه بيرجع لرقم الصفحة — مش شكل تاني.
   */
  from?: number; to?: number; total?: number;
};

/** نص الترقيم: المدى لو الإجمالي معروف، وإلا رقم الصفحة. ده المكان الوحيد اللي بيقرر. */
export function cursorLabel(c: Pick<CursorPagerInput, 'count' | 'from' | 'to' | 'total' | 'label'>): ReactNode {
  if (c.label !== undefined) return c.label;
  const known = typeof c.total === 'number' && Number.isSafeInteger(c.total) && c.total >= 0 && typeof c.from === 'number' && typeof c.to === 'number' && c.from >= 0 && c.to >= c.from;
  return known ? rangeText(c.from!, c.to!, c.total) : <>صفحة {(c.count + 1).toLocaleString('ar-EG-u-nu-latn')}</>;
}

export function cursorPagerProps(cursor: CursorPagerInput): PagerProps {
  return { label: cursorLabel(cursor), canPrev: cursor.count > 0, canNext: !!cursor.next, onPrev: cursor.onBack, onNext: () => { if (cursor.next) cursor.onNext(cursor.next); } };
}

/** Same Pager renderer; position is relative to the exact ordered record set. */
export function recordPagerProps(n: RecordNavigation): PagerProps | null {
  const index = n.ids.indexOf(n.currentId);
  if (index < 0 || new Set(n.ids).size !== n.ids.length) return null;
  const canPrev = !n.disabled && index > 0;
  const canNext = !n.disabled && index + 1 < n.ids.length;
  return {
    kind: 'record',
    label: <bdi dir="ltr">{index + 1} / {n.ids.length}</bdi>,
    note: n.scope === 'loaded-page' ? text.recordPageScope : undefined,
    canPrev, canNext,
    onPrev: () => { if (canPrev) n.onOpen(n.ids[index - 1]!); },
    onNext: () => { if (canNext) n.onOpen(n.ids[index + 1]!); },
  };
}

import { useId, type ReactNode } from 'react';
import { DisabledReason, reasonAttrs } from '../disabled-reason';
import { NumRange } from '../components';
import { controlPanelLabels as text } from '../labels';
import type { PagerInfo } from './types';

/**
 * الترقيم الواحد في السيستم (قرار 7 ديسمبر 2026 بعد ملاحظة أحمد): شكل واحد لكل شاشة —
 * زرارين مربّعين `‹ ›` والنص في النص. الفرق بين cursor و offset في **مصدر البيانات** بس،
 * مش في العرض: الكومبوننت بياخد «السابق/التالي/النص» ومش بيعرف ولا بيهمّه إزاي الترقيم شغال.
 * ممنوع أي شاشة ترسم ترقيم بنفسها أو تعمل غلاف بشكل تاني.
 */
export type PagerProps = {
  /** النص اللي في النص: «١-٨٠ من ٢٣١» في الترقيم بالمدى، أو «صفحة ٣» لو الإجمالي مش معروف. */
  label: ReactNode;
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

export function Pager({ label, canPrev, canNext, onPrev, onNext, prevReason, nextReason, note, showPrevious = true }: PagerProps) {
  const previousId = useId(), nextId = useId();
  return <nav className="control-panel-pager" aria-label={text.pagination}>
    {showPrevious && <button type="button" className="secondary control-panel-previous" aria-label={text.previous} disabled={!canPrev} {...reasonAttrs(prevReason ?? null, previousId)} onClick={() => { if (canPrev) onPrev(); }}><span aria-hidden="true" /></button>}
    <span className="wahy-odoo-range" dir="rtl">{label}</span>
    <button type="button" className="secondary control-panel-next" aria-label={text.next} disabled={!canNext} {...reasonAttrs(nextReason ?? null, nextId)} onClick={() => { if (canNext) onNext(); }}><span aria-hidden="true" /></button>
    {note && <span className="wahy-odoo-pager-note">{note}</span>}
    {prevReason && <DisabledReason id={previousId}>{prevReason}</DisabledReason>}
    {nextReason && <DisabledReason id={nextId}>{nextReason}</DisabledReason>}
  </nav>;
}

/** نص المدى للترقيم بالـoffset — مصدره `PagerInfo` اللي الشاشة بتبنيه من إجماليها. */
export function rangeLabel(pager: PagerInfo): ReactNode {
  return pager.total === 0 ? <>{text.noResults}</> : <NumRange from={pager.from} to={pager.to} total={pager.total} separator={text.rangeSeparator} />;
}

/** الترقيم بالـoffset (الشاشات اللي بتحسب من/إلى/إجمالي) على نفس الكومبوننت. */
export function pagerPropsFromInfo(pager: PagerInfo): PagerProps {
  return { label: rangeLabel(pager), canPrev: pager.canPrev, canNext: pager.canNext, onPrev: pager.onPrev, onNext: pager.onNext, prevReason: pager.prevReason, nextReason: pager.nextReason, note: pager.note };
}

/** الترقيم بالـcursor على نفس الكومبوننت: الإجمالي مش معروف، فالنص هو رقم الصفحة. */
export function cursorPagerProps(cursor: { count: number; next: string | null; onBack: () => void; onNext: (cursor: string) => void; label?: ReactNode }): PagerProps {
  return { label: cursor.label ?? <>صفحة {(cursor.count + 1).toLocaleString('ar-EG-u-nu-latn')}</>, canPrev: cursor.count > 0, canNext: !!cursor.next, onPrev: cursor.onBack, onNext: () => { if (cursor.next) cursor.onNext(cursor.next); } };
}

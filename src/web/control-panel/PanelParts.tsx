import { ActionButton } from '../ui/actions/ActionButton';
import { LabelSelect, NumRange } from '../ui/components';
// disabled-reason: props factory — الملف بيرجّع props بس؛ السطر الظاهر بيترندر في ControlPanel.tsx:80,127-128.
import { reasonAttrs } from '../ui/disabled-reason';
import type { ExportInfo } from './types';
import { controlPanelLabels as text } from '../labels';
import { SearchInput } from '../search';
import type { PanelConfig, PagerInfo, ViewMode } from './types';

/** One behavior contract for the existing React and Odoo layout adapters. */
const VIEW_ORDER: readonly ViewMode[] = ['list', 'kanban', 'form'];
export function panelViewChoices(view: PanelConfig['view']) {
  if (!view) return [];
  const available = view.available ?? ['list', 'kanban'];
  return VIEW_ORDER.filter(value => available.includes(value)).map(value => ({ value, label: text.views[value] }));
}
export function PanelSearchField({ search, facets }: Pick<PanelConfig, 'search' | 'facets'>) {
  if (!search && !facets?.length) return null;
  return <div className="cp-search-field">
    {search && <div className="cp-search"><SearchInput {...search}/></div>}
    {!!facets?.length && <div className="cp-facets" aria-label={text.activeFilters}>
      {facets.map(facet => <span className="cp-facet" key={facet.id}>
        <span className="cp-facet-label">{facet.label}</span>
        {facet.value && <span className="cp-facet-value"><bdi>{facet.value}</bdi></span>}
        <ActionButton shape="legacy" reasonVisible={false} className="cp-facet-x" ariaLabel={text.removeFilter(facet.label)} onClick={facet.onRemove} label={<>×</>} />
      </span>)}
    </div>}
  </div>;
}
export function PanelPageRange({ pager }: { pager: PagerInfo }) {
  return pager.total === 0 ? <>{text.noResults}</> : <NumRange from={pager.from} to={pager.to} total={pager.total} separator={text.rangeSeparator}/>;
}

/** Both presentation adapters use the same action guards and accessibility labels. */
export function panelExportProps(info: ExportInfo, reasonId: string) {
  return { disabled: !!info.reason, ...reasonAttrs(info.reason ?? null, reasonId), onClick: () => { if (!info.reason) info.onExport(); } };
}
export function panelPagerButtonProps(pager: PagerInfo, direction: 'prev' | 'next', reasonId: string) {
  const previous = direction === 'prev', enabled = previous ? pager.canPrev : pager.canNext, reason = previous ? pager.prevReason : pager.nextReason;
  return { 'aria-label': previous ? text.previous : text.next, disabled: !enabled, ...reasonAttrs(reason ?? null, reasonId), onClick: () => { if (enabled) (previous ? pager.onPrev : pager.onNext)(); } };
}
export function PanelGroupingSelect({ grouping }: { grouping: NonNullable<PanelConfig['grouping']> }) {
  // ٨ ديسمبر ٢٠٢٦: `bare` لأن الليبل مش ظاهر في الشريط — الاسم على `aria-label` من `text.grouping`.
  return <LabelSelect bare label={text.grouping} allowEmpty={false} value={grouping.value}
    onChange={grouping.onChange} options={grouping.options.map(o => ({ key: o.value, label: o.label }))} />;
}

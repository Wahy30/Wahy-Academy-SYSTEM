import { NumRange } from '../components';
import { controlPanelLabels as text } from '../labels';
import { SearchInput } from '../search';
import type { PanelConfig, PagerInfo, ViewMode } from '../shell/ControlPanel';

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
        <button type="button" className="cp-facet-x" aria-label={text.removeFilter(facet.label)} onClick={facet.onRemove}>×</button>
      </span>)}
    </div>}
  </div>;
}
export function PanelPageRange({ pager }: { pager: PagerInfo }) {
  return pager.total === 0 ? <>{text.noResults}</> : <NumRange from={pager.from} to={pager.to} total={pager.total} separator={text.rangeSeparator}/>;
}

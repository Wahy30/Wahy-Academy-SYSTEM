import './control-panel.css';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { DisabledReason, reasonAttrs } from './disabled-reason';
import { Icon } from './icons';
import { NumRange } from './components';
import { controlPanelLabels as text } from './labels';
import { mountControlPanel, type OdooSlots } from './odoo-control-panel/mount';
import { SearchInput } from './search';
import type { PanelConfig, ViewMode } from './shell/ControlPanel';

// أسماء طرق العرض زي أودو 19: list / kanban / form — نفس اللي في شريط React المشترك.
// زي أودو، الشريط بيعرض بس الطرق اللي الشاشة بتعلنها في cfg.view.available.
const allViews = [{ value: 'list', label: text.views.list }, { value: 'kanban', label: text.views.kanban }, { value: 'form', label: text.views.form }];

export default function OdooControlPanel({ cfg, breadcrumbs, innerRef }: {
  cfg: PanelConfig; breadcrumbs: ReactNode; innerRef?: Ref<HTMLElement>;
}) {
  const [slots, setSlots] = useState<OdooSlots>();
  const [failed, setFailed] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const filterMenu = useRef<HTMLDetailsElement>(null);
  const instance = useRef<ReturnType<typeof mountControlPanel> | null>(null);
  const state = useRef(cfg);
  state.current = cfg;
  const view = cfg.view?.mode;
  const layout = () => {
    const available = state.current.view?.available ?? (['list', 'kanban'] as ViewMode[]);
    return { view: state.current.view?.mode ?? '', views: state.current.view ? allViews.filter(view => available.includes(view.value as ViewMode)) : [], labels: text };
  };

  useEffect(() => {
    if (!host.current) return;
    let disposed = false;
    const mounted = mountControlPanel(host.current, layout(), {
      switchView: value => { if (value === 'list' || value === 'kanban' || value === 'form') state.current.view?.onChange(value); },
      focusView: () => state.current.onFocusResults?.(),
    });
    instance.current = mounted;
    void mounted.ready.then(targets => {
      if (!disposed) setSlots(targets);
    }, error => {
      if (disposed) return;
      console.error('Could not mount the Odoo control panel', error);
      setFailed(true);
    });
    return () => {
      disposed = true;
      instance.current = null;
      mounted.destroy();
    };
  }, []);

  useEffect(() => { instance.current?.update(layout()); }, [view]);
  // أثر التمرير: عنصر فيد حقيقي بيظهر بس لما الشريط محتواه أعرض من عرضه.
  // عيب QA 5 ديسمبر: الشريط بيتعمل في slot بيتحرّك بعد الـmount، فالـeffect بـ[] كان بيلاقي ref.current = null
  // وبيرجع من غير ما يسمع أي حاجة، فالفيد ماكانش بيترندر أصلًا. callback ref بيسمع أول ما العنصر يتعلّق فعلًا.
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const detach = useRef<(() => void) | null>(null);
  const [actionsScroll, setActionsScroll] = useState(false);
  const attachActions = useCallback((el: HTMLDivElement | null) => {
    detach.current?.(); detach.current = null; actionsRef.current = el;
    if (!el) return;
    const sync = () => setActionsScroll(el.scrollWidth - el.clientWidth > 1);
    sync();
    el.addEventListener('scroll', sync, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
    observer?.observe(el);
    // إعادة قياس بعد أول إطار: العرض النهائي بيستقر بعد ما الـslot ياخد مكانه.
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(sync) : null;
    detach.current = () => { el.removeEventListener('scroll', sync); observer?.disconnect(); if (raf !== null) cancelAnimationFrame(raf); };
  }, []);
  useEffect(() => () => { detach.current?.(); detach.current = null; }, []);
  const exportId = useId();
  // قرار الأب 5 ديسمبر: «تصدير CSV» أول زرار في الشريط (أقصى اليمين في RTL) فيبان عند الراحة من غير أي لاصق،
  // وباقي الأزرار بترتيبها. وأثر التمرير بقى عنصر حقيقي في الـDOM (مش mask) بيظهر بس لما يبقى فيه محتوى مخفي.
  const actions = <>{breadcrumbs}<div className="wahy-odoo-actions-wrap">
    <div className="wahy-odoo-actions" ref={attachActions}>
      {cfg.export && <button type="button" className="secondary" disabled={!!cfg.export.reason}
        {...reasonAttrs(cfg.export.reason ?? null, exportId)} onClick={cfg.export.onExport}>
        {cfg.export.label ?? text.exportVisible}
      </button>}
      {cfg.export?.reason && <DisabledReason id={exportId}>{cfg.export.reason}</DisabledReason>}
      {cfg.actions}
    </div>
    {actionsScroll && <span className="wahy-odoo-actions-fade" aria-hidden="true" data-testid="actions-fade" />}
  </div></>;
  // شرائح الفلاتر النشطة جوه إطار البحث نفسه (بند 3) — نفس اللي في شريط React المشترك.
  const search = <>
    <div className="cp-search-field">
      {cfg.search && <SearchInput {...cfg.search} />}
      {!!cfg.facets?.length && <div className="cp-facets" aria-label={text.activeFilters}>
        {cfg.facets.map(facet => <span className="cp-facet" key={facet.id}>
          <span className="cp-facet-label">{facet.label}</span>
          {facet.value && <span className="cp-facet-value"><bdi>{facet.value}</bdi></span>}
          <button type="button" className="cp-facet-x" aria-label={text.removeFilter(facet.label)} onClick={facet.onRemove}>×</button>
        </span>)}
      </div>}
    </div>
    {(cfg.filters || cfg.grouping) && <details className="control-panel-filter-menu" ref={filterMenu}>
      <summary aria-label={text.filterMenu}><Icon name="funnel" size={16} />{text.filters}</summary>
      {/* طلب أحمد 5 ديسمبر: القايمة تتقفل بعد ما يختار فلتر، ويتفتحها تاني لو عايز يختار غيره. */}
      <div className="control-panel-filter-options" onClick={event => {
        if ((event.target as HTMLElement).closest('button')) filterMenu.current?.removeAttribute('open');
      }}>
        {cfg.filters && <div className="wahy-odoo-filter-buttons">{cfg.filters}</div>}
        {cfg.grouping && <label>{text.grouping}<select value={cfg.grouping.value}
          onChange={event => cfg.grouping?.onChange(event.target.value)}>
          {cfg.grouping.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select></label>}
      </div>
    </details>}
  </>;
  const hasSearch = !!cfg.search || !!cfg.facets?.length;
  const pager = cfg.pager && <ControlPanelPager pager={cfg.pager} />;

  return <section className="wahy-odoo-panel" aria-label={text.region} ref={innerRef}>
    <div ref={host} />
    {slots ? <>
      {createPortal(actions, slots.actions)}
      {/* شاشة السجل مالهاش بحث ولا شرائح: من غير السطر ده كان بيتطبع إطار فاضي رفيع تحت الرأس. */}
      {hasSearch && createPortal(search, slots.search)}
      {createPortal(pager, slots.pager)}
    </> : failed ? <div className="control-panel-fallback">
      {actions}{search}{pager}
      {cfg.view && <label>{text.view}<select value={view} onChange={event => cfg.view?.onChange(event.target.value as ViewMode)}>
        {allViews.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select></label>}
    </div> : null}
  </section>;
}

function ControlPanelPager({ pager }: { pager: NonNullable<PanelConfig['pager']> }) {
  const previousId = useId();
  const nextId = useId();
  return <nav className="control-panel-pager" aria-label={text.pagination}>
    <button type="button" className="secondary control-panel-previous" aria-label={text.previous} disabled={!pager.canPrev}
      {...reasonAttrs(pager.prevReason ?? null, previousId)} onClick={pager.onPrev}><span aria-hidden="true" /></button>
    {/* QA 5 ديسمبر: النطاق كان بيتقلب في العربي لأن الرقمين و«من» في نص واحد باتجاه واحد. بنفصلهم بعناصر صريحة الترتيب. */}
    {pager.total === 0
      // مفيش نتائج: «0-0 من 0» بتقرا كأنها رقم غلط، فنقولها بالعربي الصريح (قاعدة تطابق الأرقام)
      ? <span className="wahy-odoo-range" dir="rtl">{text.noResults}</span>
      : <span className="wahy-odoo-range" dir="rtl"><NumRange from={pager.from} to={pager.to} total={pager.total} separator={text.rangeSeparator} /></span>}
    <button type="button" className="secondary control-panel-next" aria-label={text.next} disabled={!pager.canNext}
      {...reasonAttrs(pager.nextReason ?? null, nextId)} onClick={pager.onNext}><span aria-hidden="true" /></button>
    {pager.note && <span className="wahy-odoo-pager-note">{pager.note}</span>}
    {pager.prevReason && <DisabledReason id={previousId}>{pager.prevReason}</DisabledReason>}
    {pager.nextReason && <DisabledReason id={nextId}>{pager.nextReason}</DisabledReason>}
  </nav>;
}

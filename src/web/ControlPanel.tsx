import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { DisabledReason } from './disabled-reason';
import { Icon } from './icons';
import { controlPanelLabels as text } from './labels';
import { mountControlPanel, type OdooSlots } from './odoo-control-panel/mount';
import { PanelPageRange, PanelSearchField, panelViewChoices, PanelGroupingSelect, panelExportProps, panelPagerButtonProps } from './control-panel/PanelParts';
import type { PanelConfig } from './control-panel/types';
import { CursorPager } from './control-panel/CursorPager';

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
  const view = cfg.view?.mode, choices = panelViewChoices(cfg.view);
  const availableKey = choices.map(choice => choice.value).join(',');
  const layout = () => ({ view: state.current.view?.mode ?? '', views: panelViewChoices(state.current.view), labels: text });

  useEffect(() => {
    if (!host.current) return;
    let disposed = false;
    const mounted = mountControlPanel(host.current, layout(), {
      switchView: value => { const choice = panelViewChoices(state.current.view).find(option => option.value === value); if (choice) state.current.view?.onChange(choice.value); },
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

  useEffect(() => { instance.current?.update(layout()); }, [view, availableKey]);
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
    <div className="wahy-odoo-actions" ref={attachActions} onFocusCapture={event => {
      const target=event.target, region=event.currentTarget;
      if (target===region || !(target instanceof HTMLElement) || region.scrollWidth<=region.clientWidth+1) return;
      const a=region.getBoundingClientRect(), b=target.getBoundingClientRect(), left=b.left<a.left?b.left-a.left:b.right>a.right?b.right-a.right:0;
      if (left) region.scrollBy({left,behavior:'instant'});
    }} role={actionsScroll?'region':undefined} aria-label={actionsScroll?'إجراءات قابلة للتمرير أفقيًا':undefined} tabIndex={actionsScroll?0:undefined}>
      {cfg.create}
      {cfg.export && <button type="button" className="secondary" {...panelExportProps(cfg.export, exportId)}>
        {cfg.export.label ?? text.exportVisible}
      </button>}
      {cfg.export?.reason && <DisabledReason id={exportId}>{cfg.export.reason}</DisabledReason>}
      {cfg.actions}
    </div>
    {actionsScroll && <span className="wahy-odoo-actions-fade" aria-hidden="true" data-testid="actions-fade" />}
  </div>{cfg.description && <div className="cp-description">{cfg.description}</div>}</>;
  // شرائح الفلاتر النشطة جوه إطار البحث نفسه (بند 3) — نفس اللي في شريط React المشترك.
  const search = <>
    <PanelSearchField search={cfg.search} facets={cfg.facets}/>
    {(cfg.filters || cfg.grouping) && <details className="control-panel-filter-menu" ref={filterMenu}>
      <summary aria-label={text.filterMenu}><Icon name="funnel" size={16} />{text.filters}</summary>
      {/* طلب أحمد 5 ديسمبر: القايمة تتقفل بعد ما يختار فلتر، ويتفتحها تاني لو عايز يختار غيره. */}
      <div className="control-panel-filter-options" onClick={event => {
        if (event.target instanceof Element && event.target.closest('button')) filterMenu.current?.removeAttribute('open');
      }}>
        {cfg.filters && <div className="wahy-odoo-filter-buttons">{cfg.filters}</div>}
        {cfg.grouping && <label>{text.grouping}<PanelGroupingSelect grouping={cfg.grouping}/></label>}
      </div>
    </details>}
  </>;
  const hasSearch = !!cfg.search || !!cfg.facets?.length || !!cfg.filters || !!cfg.grouping;
  const pager = cfg.pager ? <ControlPanelPager pager={cfg.pager} /> : cfg.cursorPager ? <CursorPager {...cfg.cursorPager} className="cp-cursor-pager" reasonPrefix="cp-cursor"/> : null;

  return <section className="wahy-odoo-panel" aria-label={text.region} ref={innerRef}>
    <div ref={host} />
    {slots ? <>
      {createPortal(actions, slots.actions)}
      {/* شاشة السجل مالهاش بحث ولا شرائح: من غير السطر ده كان بيتطبع إطار فاضي رفيع تحت الرأس. */}
      {hasSearch && createPortal(search, slots.search)}
      {createPortal(pager, slots.pager)}
    </> : <div className="control-panel-fallback" data-state={failed ? 'failed' : 'mounting'}>
      {actions}{hasSearch && search}{pager}
      {cfg.view && choices.length > 1 && <label>{text.view}<select value={view} onChange={event => { const choice = choices.find(option => option.value === event.target.value); if (choice) cfg.view?.onChange(choice.value); }}>
        {choices.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select></label>}
    </div>}
  </section>;
}

function ControlPanelPager({ pager }: { pager: NonNullable<PanelConfig['pager']> }) {
  const previousId = useId();
  const nextId = useId();
  return <nav className="control-panel-pager" aria-label={text.pagination}>
    <button type="button" className="secondary control-panel-previous" {...panelPagerButtonProps(pager, 'prev', previousId)}><span aria-hidden="true" /></button>
    {/* QA 5 ديسمبر: النطاق كان بيتقلب في العربي لأن الرقمين و«من» في نص واحد باتجاه واحد. بنفصلهم بعناصر صريحة الترتيب. */}
    <span className="wahy-odoo-range" dir="rtl"><PanelPageRange pager={pager}/></span>
    <button type="button" className="secondary control-panel-next" {...panelPagerButtonProps(pager, 'next', nextId)}><span aria-hidden="true" /></button>
    {pager.note && <span className="wahy-odoo-pager-note">{pager.note}</span>}
    {pager.prevReason && <DisabledReason id={previousId}>{pager.prevReason}</DisabledReason>}
    {pager.nextReason && <DisabledReason id={nextId}>{pager.nextReason}</DisabledReason>}
  </nav>;
}

import '../control-panel.css';
import { createContext, Fragment, lazy, Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { canOpenPage, type Page } from '../access';
import type { Me } from '../api';
import type { PageArgs } from '../hash-route';
import { pageLabel } from '../Navigation';
import { DisabledReason } from '../disabled-reason';
import { DETAIL_PARENT, sectionForRoute } from './sections';
import { PanelPageRange, PanelSearchField, panelViewChoices, PanelGroupingSelect, panelExportProps, panelPagerButtonProps } from '../control-panel/PanelParts';
import type { Crumb, PanelConfig, ViewMode } from '../control-panel/types';
import { CursorPager } from '../control-panel/CursorPager';
import { Icon } from '../icons';
import { controlPanelLabels as text } from '../labels';
const OdooControlPanel = lazy(() => import('../ControlPanel'));

// «شريط التحكم» — مكوّن واحد في الكور: المسار + صف الأزرار + البحث + فلاتر/تجميع حسب/المفضلة + الندّافة.
// كل قسم بيعلن محتواه فقط؛ مفيش قسم بيكتب نسخة من الشريط عنده.
export type { Crumb, PagerInfo, ViewMode, Facet, ExportInfo, PanelConfig } from '../control-panel/types';

/**
 * شريط شاشة السجل (الفاتورة المفتوحة / بطاقة الأسرة): المسار بياخد اسم السجل الحقيقي، والمبدّل بيبدأ على
 * «نموذج» ومعه «قائمة» بترجّع للقايمة — نفس اللي بيعمله أودو لما تفتح سجل.
 * التسمية null معناها إن السجل لسه بيحمّل: بنسيب الشريط من غير مسار سجل بدل ما نعرض معرّف خام.
 */
export function recordPanel(label: string | null, onBackToList: () => void, options: { variant?: 'odoo' } = {}): PanelConfig {
  return {
    ...(options.variant ? { variant: options.variant } : {}),
    ...(label ? { record: { label } } : {}),
    view: { mode: 'form', available: ['form', 'list'], onChange: m => { if (m === 'list') onBackToList(); } },
  };
}

type Store = { set: (c: PanelConfig | null) => void };
const PanelCtx = createContext<Store | null>(null);

/** الصفحة بتعلن شريط التحكم بتاعها من غير ما ترسمه. المفتاح بيوصف الحالة اللي الشريط بيعرضها. */
export function useToolbar(cfg: PanelConfig, key: string) {
  const store = useContext(PanelCtx);
  const ref = useRef(cfg);
  ref.current = cfg;
  useEffect(() => { store?.set(ref.current); return () => store?.set(null); }, [store, key]);
  return store !== null;
}

export function PanelHost({ page, args, familyId, onNavigate, me, children }: { page: Page; args: PageArgs; familyId?: string; onNavigate: (p: Page, a?: PageArgs) => void; me?: Me; children: ReactNode }) {
  const route = JSON.stringify([page, args, familyId ?? null]);
  const [registration, setRegistration] = useState<{ route: string; cfg: PanelConfig | null }>();
  const store = useMemo<Store>(() => ({ set: cfg => setRegistration({ route, cfg }) }), [route]);
  const cfg = registration?.route === route ? registration.cfg : null;
  // ارتفاع شريط التحكم الثابت: رأس الجدول الثابت والـscroll-padding بيقفوا تحته بالظبط (بيتغير لو الشريط لفّ سطر).
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const noPanel = page === 'launcher';
  useLayoutEffect(() => {
    const style = document.documentElement.style;
    const el = panel;
    // An existing host without a panel owns an explicit zero. Removing the variable here
    // would activate the legacy 71px scroll-padding fallback on the launcher.
    if (noPanel || !el) { style.setProperty('--cp-h', '0px'); return () => style.removeProperty('--cp-h'); }
    let active = true;
    const measure = () => { if (active) style.setProperty('--cp-h', el.offsetHeight + 'px'); };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el); window.addEventListener('resize', measure);
    return () => { active = false; ro?.disconnect(); window.removeEventListener('resize', measure); style.removeProperty('--cp-h'); };
  }, [panel, noPanel]);
  // صفحة الأقسام (قرار أحمد 5 ديسمبر 2026): مفيش شريط تحكم خالص — لا قوائم ولا شريط فتات.
  // الصفحة أيقونات الأقسام بس، والمزوّد بيفضل عشان أي شاشة جوه تقدر تسجّل إعداداتها.
  if (noPanel) return <PanelCtx.Provider value={store}>{children}
  </PanelCtx.Provider>;
  return <PanelCtx.Provider value={store}>
    <ControlPanel innerRef={setPanel} page={page} args={args} familyId={familyId} cfg={cfg} onNavigate={onNavigate} me={me} />
    {children}
  </PanelCtx.Provider>;
}

export function ControlPanel({ page, args, familyId, cfg, onNavigate, innerRef, me }: { page: Page; args: PageArgs; familyId?: string; cfg: PanelConfig | null; onNavigate: (p: Page, a?: PageArgs) => void; innerRef?: Ref<HTMLElement>; me?: Me }) {
  const section = sectionForRoute(page, args);
  const currentLabel = pageLabel(page);
  // المسار بيعرض بس الصفحات اللي الحساب ده يقدر يفتحها (طلب مراجعة 4 ديسمبر) — مفيش لينك بيوصل لصفحة غير مصرح بها
  const allowed = (p?: Page) => !me || !p || canOpenPage(me, p);
  // صفحة سجل ليها قايمة أب (تقرير تقدم): القسم › القايمة › السجل — والرجوع للقايمة من المسار المشترك نفسه.
  const parent = DETAIL_PARENT[page];
  const crumbs: Crumb[] = cfg?.crumbs ?? (parent ? [
    ...(allowed(section.home) && section.home !== parent ? [{ label: section.label, page: section.home }] : []),
    ...(allowed(parent) ? [{ label: pageLabel(parent), page: parent }] : []),
    cfg?.record ?? { label: currentLabel },
  ] : [
    ...(allowed(section.home) ? [{ label: section.label, page: section.home }] : []),
    { label: currentLabel, page, args },
    ...(cfg?.record ? [cfg.record] : []),
  ]);
  const breadcrumbs = <nav className="cp-crumbs" aria-label={text.breadcrumbs}>
        {crumbs.map((c, i) => i === crumbs.length - 1
          ? <span className="topbar-title" key={'c' + i} aria-current="page"><strong>{c.label}</strong></span>
          : <Fragment key={'c' + i}><button type="button" className="cp-crumb" onClick={() => c.page && onNavigate(c.page, c.args)}>{c.label}</button><span className="cp-sep" aria-hidden="true">›</span></Fragment>)}
      </nav>;
  if (cfg?.variant === 'odoo') return <Suspense fallback={null}>
    <OdooControlPanel cfg={cfg} breadcrumbs={breadcrumbs} innerRef={innerRef} />
  </Suspense>;
  // الشرائح بقت جوه خانة البحث نفسها زي أودو (بند 3): المستخدم بيشوف الفلتر النشط جنب اللي بيكتبه،
  // مش سطر منفصل تحته. الخانة بتفضل واحدة سواء فيه بحث أو شرائح أو الاتنين.
  // زي أودو: المبدّل بيعرض بس طرق العرض اللي الشاشة دي بتدعمها (قائمة + كانبان على القوايم،
  // ونموذج + قائمة على شاشة السجل). طريقة مش مدعومة مش بتظهر معطّلة — بتغيب زي ما بتغيب في أودو.
  const switcher = (() => {
    if (!cfg?.view) return null;
    const choices = panelViewChoices(cfg.view);
    if (choices.length < 2) return null;
    const icons: Record<ViewMode, string> = { list: 'listView', kanban: 'kanbanView', form: 'formView' };
    return <div className="cp-views" role="group" aria-label={text.view}>
      {choices.map(({value: mode, label}) =>
        <button type="button" key={mode} aria-pressed={cfg.view!.mode === mode} aria-label={label} title={label}
          onClick={() => cfg.view!.onChange(mode)}><Icon name={icons[mode]} size={16} /></button>)}
    </div>;
  })();
  return <section className="control-panel" aria-label="شريط التحكم" ref={innerRef}>
    <div className="cp-top">
      {breadcrumbs}
      {cfg?.search || cfg?.facets?.length ? <PanelSearchField search={cfg?.search} facets={cfg?.facets}/> : <span className="cp-search-empty" aria-hidden="true" />}
    </div>
    <div className="cp-bottom">
      {cfg?.actions && <div className="cp-actions">{cfg.actions}</div>}
      <div className="cp-controls">
        {cfg?.filters && <details className="cp-pop"><summary>فلاتر</summary><div className="cp-pop-body">{cfg.filters}</div></details>}
        {cfg?.grouping && <label className="cp-grouping"><span>تجميع حسب</span><PanelGroupingSelect grouping={cfg.grouping}/></label>}
        {cfg?.export && <button type="button" className="cp-btn" {...panelExportProps(cfg.export, 'cp-export-reason')}>{cfg.export.label ?? text.exportVisible}</button>}
        {cfg?.export?.reason && <DisabledReason id="cp-export-reason">{cfg.export.reason}</DisabledReason>}
      </div>
      <div className="cp-trailing">
        {switcher}
        {cfg?.cursorPager && !cfg.pager && <CursorPager {...cfg.cursorPager} className="cp-cursor-pager" reasonPrefix="cp-cursor"/>}
        {cfg?.pager && <div className="cp-pager">
          <button type="button" {...panelPagerButtonProps(cfg.pager, 'prev', 'cp-prev-reason')}>‹</button>
          <span className="cp-range" dir="rtl"><PanelPageRange pager={cfg.pager}/></span>{cfg.pager.note && <span className="cp-range-note">{cfg.pager.note}</span>}
          <button type="button" {...panelPagerButtonProps(cfg.pager, 'next', 'cp-next-reason')}>›</button>
          {/* سبب تعطيل السهم في نفس سطر الندّافة، مش سطر لوحده تحتها (ملاحظة أحمد 4 ديسمبر) */}
          {(cfg.pager.prevReason || cfg.pager.nextReason) && <span className="cp-reasons">
            {cfg.pager.prevReason && <DisabledReason id="cp-prev-reason">{cfg.pager.prevReason}</DisabledReason>}
            {cfg.pager.nextReason && <DisabledReason id="cp-next-reason">{cfg.pager.nextReason}</DisabledReason>}
          </span>}
        </div>}
      </div>
    </div>
  </section>;
}

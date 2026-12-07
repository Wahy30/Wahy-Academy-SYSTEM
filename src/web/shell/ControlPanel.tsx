import '../control-panel.css';
import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { canOpenPage, type Page } from '../access';
import type { Me } from '../api';
import type { PageArgs } from '../hash-route';
import { pageLabel } from '../Navigation';
import { DETAIL_PARENT, sectionForRoute } from './sections';
import type { Crumb, PanelConfig } from '../control-panel/types';
import { controlPanelLabels as text } from '../labels';
import { isListLayout } from '../list/layout';
import { PageDescriptionCtx, type DescriptionRenderer } from '../page-description';
// قرار أحمد 7 ديسمبر: شريط واحد بشكل واحد في كل الشاشات (شكل الفواتير). بقى في كل صفحة، فمبقاش فيه فايدة من التحميل المتأخر.
import OdooControlPanel from '../ControlPanel';

// «شريط التحكم» — مكوّن واحد في الكور: المسار + صف الأزرار + البحث + فلاتر/تجميع حسب/المفضلة + الندّافة.
// كل قسم بيعلن محتواه فقط؛ مفيش قسم بيكتب نسخة من الشريط عنده.
export type { Crumb, PagerInfo, ViewMode, Facet, ExportInfo, PanelConfig } from '../control-panel/types';

/**
 * شريط شاشة السجل (الفاتورة المفتوحة / بطاقة الأسرة): المسار بياخد اسم السجل الحقيقي، والمبدّل بيبدأ على
 * «نموذج» ومعه «قائمة» بترجّع للقايمة — نفس اللي بيعمله أودو لما تفتح سجل.
 * التسمية null معناها إن السجل لسه بيحمّل: بنسيب الشريط من غير مسار سجل بدل ما نعرض معرّف خام.
 */
export function recordPanel(label: string | null, onBackToList: () => void): PanelConfig {
  return {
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
  // صفحة ليست (طلب أحمد 7 ديسمبر): علامة على <html> زي --cp-h، والـCSS بيفرد المحتوى بعرض الشاشة.
  const listLayout = isListLayout(page, familyId, cfg?.view?.mode);
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (listLayout) root.dataset.layout = 'list'; else delete root.dataset.layout;
    return () => { delete root.dataset.layout; };
  }, [listLayout]);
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
  const [description, setDescription] = useState<DescriptionRenderer | null>(null);
  return <PageDescriptionCtx.Provider value={setDescription}>
    <OdooControlPanel cfg={{ ...(cfg ?? {}), ...(description ? { description: description() } : {}) }} breadcrumbs={breadcrumbs} innerRef={innerRef} />
  </PageDescriptionCtx.Provider>;
}

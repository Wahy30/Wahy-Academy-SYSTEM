import { createContext, Fragment, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { canOpenPage, type Page } from '../access';
import type { Me } from '../api';
import type { PageArgs } from '../hash-route';
import { pageLabel } from '../Navigation';
import { Icon } from '../icons';
import { DisabledReason, reasonAttrs } from '../disabled-reason';
import { sectionForRoute } from './sections';
import { pageRange } from '../list/page-size';

// «شريط التحكم» — مكوّن واحد في الكور: المسار + صف الأزرار + البحث + فلاتر/تجميع حسب/المفضلة + الندّافة.
// كل قسم بيعلن محتواه فقط؛ مفيش قسم بيكتب نسخة من الشريط عنده.
export type Crumb = { label: string; page?: Page; args?: PageArgs };
export type PagerInfo = { from: number; to: number; total?: number; /** شرح الفرق بين عدد الصفوف والإجمالي (مثال: مسودات فوق القائمة) */ note?: string; canPrev: boolean; canNext: boolean; onPrev: () => void; onNext: () => void; prevReason?: string | null; nextReason?: string | null };
export type ViewMode = 'rows' | 'cards';
/** شريحة فلتر نشط: بتظهر في الشريط باسم الفلتر وقيمته، و× بيشيل الفلتر ده بس (مش كل الفلاتر). */
export type Facet = { id: string; label: string; value?: string; onRemove: () => void };
/** تصدير CSV: بيصدّر الصفوف الظاهرة بعد الفلاتر، ومفيش تصدير من غير سبب واضح لو مش متاح. */
export type ExportInfo = { label?: string; onExport: () => void; reason?: string | null };
export type PanelConfig = {
  record?: Crumb;
  actions?: ReactNode;
  search?: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; numeric?: boolean };
  filters?: ReactNode;
  grouping?: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void };
  favorites?: { reason: string; onSave?: () => void };
  facets?: Facet[];
  export?: ExportInfo;
  pager?: PagerInfo;
  view?: { mode: ViewMode; onChange: (m: ViewMode) => void };
};

type Store = { set: (c: PanelConfig | null) => void };
const PanelCtx = createContext<Store | null>(null);

/** الصفحة بتعلن شريط التحكم بتاعها من غير ما ترسمه. المفتاح بيوصف الحالة اللي الشريط بيعرضها. */
export function useToolbar(cfg: PanelConfig, key: string) {
  const store = useContext(PanelCtx);
  const ref = useRef(cfg);
  ref.current = cfg;
  useEffect(() => { store?.set(ref.current); return () => store?.set(null); }, [store, key]);
}

export function PanelHost({ page, args, onNavigate, me, children }: { page: Page; args: PageArgs; onNavigate: (p: Page, a?: PageArgs) => void; me?: Me; children: ReactNode }) {
  const [cfg, setCfg] = useState<PanelConfig | null>(null);
  const [store] = useState<Store>(() => ({ set: setCfg })); // مرجع ثابت: لو اتغير كل رندر هيحصل حلقة تحديث
  const route = page + ':' + JSON.stringify(args);
  useEffect(() => { setCfg(null); }, [route]); // صفحة جديدة = شريط جديد (مفيش شريط صفحة قديمة)
  // ارتفاع شريط التحكم الثابت: رأس الجدول الثابت والـscroll-padding بيقفوا تحته بالظبط (بيتغير لو الشريط لفّ سطر).
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = panel.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--cp-h', el.offsetHeight + 'px'));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  // صفحة الأقسام مالهاش شريط كنترول بانل خالص (طلب أحمد 4 ديسمبر)
  if (page === 'launcher') return <PanelCtx.Provider value={store}>{children}</PanelCtx.Provider>;
  return <PanelCtx.Provider value={store}>
    <ControlPanel innerRef={panel} page={page} args={args} cfg={cfg} onNavigate={onNavigate} me={me} />
    {children}
  </PanelCtx.Provider>;
}

// «من-إلى من الإجمالي»؛ لو الـAPI لسه ما بيرجّعش الإجمالي بنعرض «من-إلى» بس بدل علامة استفهام.
const range = (p: PagerInfo) => pageRange(p.from, p.to, p.total);

export function ControlPanel({ page, args, cfg, onNavigate, innerRef, me }: { page: Page; args: PageArgs; cfg: PanelConfig | null; onNavigate: (p: Page, a?: PageArgs) => void; innerRef?: RefObject<HTMLElement | null>; me?: Me }) {
  const section = sectionForRoute(page, args);
  // المسار بيعرض بس الصفحات اللي الحساب ده يقدر يفتحها (طلب مراجعة 4 ديسمبر) — مفيش لينك بيوصل لصفحة غير مصرح بها
  const allowed = (p?: Page) => !me || !p || canOpenPage(me, p);
  const crumbs: Crumb[] = [
    ...(allowed(section.home) ? [{ label: section.label, page: section.home }] : []),
    { label: pageLabel(page), page, args },
    ...(cfg?.record ? [cfg.record] : []),
  ];
  const favReason = cfg?.favorites?.reason ?? null;
  return <section className="control-panel" aria-label="شريط التحكم" ref={innerRef}>
    <div className="cp-top">
      <nav className="cp-crumbs" aria-label="مسار التنقل">
        {crumbs.map((c, i) => i === crumbs.length - 1
          ? <span className="topbar-title" key={'c' + i} aria-current="page"><strong>{c.label}</strong></span>
          : <Fragment key={'c' + i}><button type="button" className="cp-crumb" onClick={() => c.page && onNavigate(c.page, c.args)}>{c.label}</button><span className="cp-sep" aria-hidden="true">›</span></Fragment>)}
      </nav>
      {cfg?.search
        ? <label className="cp-search"><span className="cp-search-label">{cfg.search.label}</span><input type="search" value={cfg.search.value} placeholder={cfg.search.placeholder} inputMode={cfg.search.numeric ? 'numeric' : undefined} onChange={e => cfg.search!.onChange(e.target.value)} /></label>
        : <span className="cp-search-empty" aria-hidden="true" />}
    </div>
    {cfg?.facets && cfg.facets.length > 0 && <div className="cp-facets" aria-label="الفلاتر النشطة">
      {cfg.facets.map(f => <span className="cp-facet" key={f.id}>
        <span className="cp-facet-label">{f.label}</span>
        {f.value && <span className="cp-facet-value">{f.value}</span>}
        <button type="button" className="cp-facet-x" aria-label={'حذف فلتر ' + f.label} onClick={f.onRemove}>×</button>
      </span>)}
    </div>}
    <div className="cp-bottom">
      {cfg?.actions && <div className="cp-actions">{cfg.actions}</div>}
      <div className="cp-controls">
        {cfg?.filters && <details className="cp-pop"><summary>فلاتر</summary><div className="cp-pop-body">{cfg.filters}</div></details>}
        {cfg?.grouping && <label className="cp-grouping"><span>تجميع حسب</span><select value={cfg.grouping.value} onChange={e => cfg.grouping!.onChange(e.target.value)}>{cfg.grouping.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>}
        {cfg?.favorites?.onSave && <button type="button" className="cp-btn" {...reasonAttrs(favReason, 'cp-fav-reason')} onClick={() => cfg.favorites!.onSave!()}><Icon name="tag" size={16} />المفضلة</button>}
        {cfg?.export && <button type="button" className="cp-btn" disabled={!!cfg.export.reason} {...reasonAttrs(cfg.export.reason ?? null, 'cp-export-reason')} onClick={() => { if (!cfg.export!.reason) cfg.export!.onExport(); }}>{cfg.export.label ?? 'تصدير الصفحة الظاهرة CSV'}</button>}
        {cfg?.export?.reason && <DisabledReason id="cp-export-reason">{cfg.export.reason}</DisabledReason>}
      </div>
      <div className="cp-trailing">
        {cfg?.view && <div className="cp-views" role="group" aria-label="طريقة العرض">
          <button type="button" aria-pressed={cfg.view.mode === 'rows'} onClick={() => cfg.view!.onChange('rows')}>صفوف</button>
          <button type="button" aria-pressed={cfg.view.mode === 'cards'} onClick={() => cfg.view!.onChange('cards')}>كروت</button>
        </div>}
        {cfg?.pager && <div className="cp-pager">
          <button type="button" aria-label="الصفحة السابقة" disabled={!cfg.pager.canPrev} {...reasonAttrs(cfg.pager.prevReason ?? null, 'cp-prev-reason')} onClick={cfg.pager.onPrev}>‹</button>
          <span className="cp-range" dir="ltr">{range(cfg.pager)}</span>{cfg.pager.note && <span className="cp-range-note">{cfg.pager.note}</span>}
          <button type="button" aria-label="الصفحة التالية" disabled={!cfg.pager.canNext} {...reasonAttrs(cfg.pager.nextReason ?? null, 'cp-next-reason')} onClick={cfg.pager.onNext}>›</button>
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

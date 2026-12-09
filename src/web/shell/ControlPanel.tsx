import '../control-panel.css';
import { useLayoutEffect, useMemo, useState, type ReactNode, type Ref } from 'react';
// من الواجهة العامة للطبقة الأولى، مش من ملف جوه `ui/` — `deep_ui_import` بيمنع الاستيراد الجوّه.
import { PanelCtx, useToolbar, type PanelStore } from '../ui';
import { canOpenPage, type Page } from '../access';
import type { Me } from '../api';
import type { PageArgs } from '../hash-route';
import type { Crumb, PanelConfig, RecordNavigation, FormEditStatus } from '../control-panel/types';
import { resolveTrail } from '../routes/resolve';
import { Breadcrumbs } from '../Breadcrumbs';
import { isListLayout } from '../list/layout';
import { ListLayoutCtx, PageDescriptionCtx, type DescriptionRenderer } from '../page-description';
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
export function recordPanel(label: string | null, onBackToList: () => void, recordNavigation?: RecordNavigation): PanelConfig {
  return {
    ...(label ? { record: { label } } : {}),
    ...(recordNavigation ? { recordNavigation } : {}),
    view: { mode: 'form', available: ['form', 'list'], onChange: m => { if (m === 'list') onBackToList(); } },
  };
}

// ٩ ديسمبر ٢٠٢٦: الـcontext والهوك انتقلوا للطبقة الأولى (`web/ui/panel-store`) — الشاشات بتستوردهم من
// `web/ui` بدل الشِل، فمفيش استيراد مقلوب جديد. بنعيد تصديرهم هنا عشان الشاشات القديمة ماتتغيرش.
type Store = PanelStore;
export { PanelCtx, useToolbar } from '../ui/panel-store';

export function PanelHost({ page, args, familyId, onNavigate, me, children }: { page: Page; args: PageArgs; familyId?: string; onNavigate: (p: Page, a?: PageArgs) => void; me?: Me; children: ReactNode }) {
  const route = JSON.stringify([page, args, familyId ?? null]);
  const [registration, setRegistration] = useState<{ route: string; cfg: PanelConfig | null }>();
  const [editor, setEditor] = useState<{ route: string; token: object; status: FormEditStatus }>();
  const store = useMemo<Store>(() => ({
    set: cfg => setRegistration({ route, cfg }),
    registerFormStatus: page === 'launcher' ? undefined : status => {
      const token = {};
      setEditor({ route, token, status });
      return () => setEditor(current => current?.token === token ? undefined : current);
    },
  }), [route, page]);
  const viewConfig = registration?.route === route ? registration.cfg : null;
  const cfg = editor?.route === route ? { ...viewConfig, formStatus: editor.status } : viewConfig;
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
    // كسري مش مقرّب (نفس سبب --shell-bar-h): التقريب لتحت كان بيطلّع سكرول بار للصفحة على زوم 125%.
    const measure = () => { if (active) style.setProperty('--cp-h', (el.getBoundingClientRect().height || el.offsetHeight) + 'px'); };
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
    <ListLayoutCtx.Provider value={listLayout}>{children}</ListLayoutCtx.Provider>
  </PanelCtx.Provider>;
}

export function ControlPanel({ page, args, familyId, cfg, onNavigate, innerRef, me }: { page: Page; args: PageArgs; familyId?: string; cfg: PanelConfig | null; onNavigate: (p: Page, a?: PageArgs) => void; innerRef?: Ref<HTMLElement>; me?: Me }) {
  // المسار كله من resolveTrail: الشجرة والأسماء والصلاحية من جدول المسارات، والشاشة بتدي اسم السجل بس.
  const allowed = (p?: Page) => !me || !p || canOpenPage(me, p);
  // المسار كله من resolveTrail، والوصف بيتسجل من الشاشة عن طريق PageDescriptionCtx (ترتيب الهيدر على نمط أودو).
  const trail = resolveTrail(page, args, { canOpen: allowed, deeper: cfg?.record, override: cfg?.crumbs });
  const breadcrumbs = <Breadcrumbs trail={trail} onNavigate={onNavigate} />;
  const [description, setDescription] = useState<DescriptionRenderer | null>(null);
  return <PageDescriptionCtx.Provider value={setDescription}>
    <OdooControlPanel cfg={{ ...(cfg ?? {}), ...(description ? { description: description() } : {}) }} breadcrumbs={breadcrumbs} innerRef={innerRef} />
  </PageDescriptionCtx.Provider>;
}

import { ActionButton } from '../ui/actions/ActionButton';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ROLE_LABELS, type Me } from '../api';
import type { Page } from '../access';
import type { PageArgs } from '../hash-route';
import { Icon } from '../ui/icons';
import { SECTIONS, itemMatches, itemPages, menuKey, sectionForRoute, sectionSettings, visibleItems, type MenuItem } from './sections';
import { pageLabel } from '../Navigation';
import { NotificationBell } from './NotificationBell';
import { usePanelHistory } from '../use-panel-history';

// الشريط العلوي المشترك (مواصفة أحمد 5 ديسمبر 2026، تصميم أودو بمنطق React — مفيش كود أودو):
// ديسكتوب: زر «الأقسام» ثابت + اسم القسم + منيوهات القسم الحالي بس (منيو ليها صب بتفتح منسدلة
// مستوى واحد، منيو من غير صب رابط مباشر) + اللي مابيلحقش بيلمّه تحت «المزيد» + ترس إعدادات القسم + قائمة المستخدم.
// موبايل 390: صف واحد — [الأقسام] + اسم القسم + [قائمة القسم]؛ الزر بيفتح لوحة واحدة فيها
// مجموعات القسم قابلة للتوسيع. ممنوع سكرول أفقي جوّه الشريط.
// مفتاح البند من sections.ts — مصدر واحد؛ كان هنا (page + tab) وبس فالبندين اللي على نفس الصفحة كانوا بيتصادموا.
const secKey = menuKey;
// موضع المنسدلة بالبكسل: .shell-menu عليه overflow-x:auto فبيقُص أي منسدلة absolute جوّاه، فبنتحسبها fixed
const menuPos = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  const w = Math.min(240, Math.max(0, window.innerWidth - 16));
  return { top: Math.round(r.bottom + 6), left: Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8))) };
};

export function ShellBar({ me, page, args, familyId, onNavigate, onLogout, assistant }: { me: Me; page: Page; args: PageArgs; familyId?: string; onNavigate: (p: Page, a?: PageArgs) => void; onLogout: () => void; assistant?: ReactNode }) {
  const launcher = page === 'launcher', section = sectionForRoute(page, args);
  const items = visibleItems(me, section);
  const settings = sectionSettings(me, section);
  const [user, setUser] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  // موضع المنسدلة بالبكسل (fixed): .shell-menu عليه overflow-x:auto فبيقُص أي منسدلة absolute جوّاه
  const [menuAt, setMenuAt] = useState<{ top: number; left: number } | null>(null);
  // الزر اللي فتح المنسدلة أو اللوحة: Escape بيرجّع الفوكس عليه (بند 1 في مراجعة Gemini 5 ديسمبر)
  const opener = useRef<HTMLElement | null>(null);
  const placeMenu = (el: HTMLElement) => { opener.current = el; setMenuAt(menuPos(el)); };
  // 8 ديسمبر 2026: لوحة قايمة الموبايل بتغطي الشاشة (role=dialog) — بقت مدخل هيستوري، والرجوع بيقفلها.
  const panelNav = usePanelHistory<string>(), panel = panelNav.open !== null;
  const bar = useRef<HTMLElement>(null);
  const argsKey = JSON.stringify(args);
  useEffect(() => { setUser(false); setOpenMenu(null); panelNav.dismiss(); }, [page, argsKey]); // التنقل بيقفل القوايم واللوحة
  useEffect(() => {
    if (!user && !openMenu && !panel) return;
    const off = (e: MouseEvent) => { if (!bar.current?.contains(e.target as Node)) { setUser(false); setOpenMenu(null); panelNav.dismiss(); } };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [user, openMenu, panel]);
  // بند 1 (مراجعة Gemini): مفيش أي طريقة تقفل القوايم بلوحة المفاتيح — Escape بيقفل المفتوح ويرجّع الفوكس على الزر اللي فتحه.
  const anyOpen = user || openMenu !== null || panel;
  useEffect(() => {
    if (!anyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const target = opener.current;
      setUser(false); setOpenMenu(null); panelNav.closePanel();
      if (target && document.contains(target)) target.focus();
      opener.current = null;
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [anyOpen]);
  // بند 3 (مراجعة Gemini): المنسدلة fixed وموضعها كان بيتحسب مرة واحدة لحظة الفتح، فأي resize بيسيبها بره الشاشة.
  // بنعيد الحساب من نفس الزر على resize وأي سكرول، ولو الزر خرج من الشاشة أو اتشال بنقفل القائمة.
  useEffect(() => {
    if (openMenu === null) return;
    const reposition = () => {
      const el = opener.current;
      if (!el || !document.contains(el)) { setOpenMenu(null); return; }
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.bottom < 0 || r.top > window.innerHeight) { setOpenMenu(null); return; }
      setMenuAt(menuPos(el));
    };
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => { window.removeEventListener('resize', reposition); window.removeEventListener('scroll', reposition, true); };
  }, [openMenu]);
  const go = (item: MenuItem) => {
    setUser(false); setOpenMenu(null); panelNav.dismiss();
    if (item.page) onNavigate(item.page, item.args);
  };
  // ارتفاع الشريط الفعلي: الـsticky تحته (شريط التحكم ورأس الجدول) لازم يتبع الارتفاع الجديد لو الشريط لفّ سطر.
  useLayoutEffect(() => {
    const el = bar.current; if (!el) return;
    const style = document.documentElement.style;
    // طلب أحمد 7 ديسمبر (11 م): الارتفاع الكسري مش المقرّب. offsetHeight بيقرّب (64.4 → 64)، فعلى زوم/سكيل
    // ويندوز 125% شاشة السجل (100dvh − الشريطين) كانت بتطلع أطول من الشاشة بكسر بكسل → سكرول بار للصفحة كلها.
    const measure = () => { const h = el.getBoundingClientRect().height || el.offsetHeight; if (h > 0) style.setProperty('--shell-bar-h', h + 'px'); };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el); window.addEventListener('resize', measure);
    // The shell owns this measured override; after teardown consumers fall back to tokens.css (46px), not the last launcher height.
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); style.removeProperty('--shell-bar-h'); };
  }, [launcher]);
  const [isSmall, setIsSmall] = useState(() => typeof window !== 'undefined'
    && (typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 900px)').matches : window.innerWidth < 900));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 900px)');
    const on = () => setIsSmall(mq.matches);
    on(); mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // «المزيد» (بند 1): اللي مابيلحقش في الشريط بيلمّه تحت منسدلة واحدة. fit = عدد المنيوهات الظاهرة.
  const [fit, setFit] = useState(items.length);
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => { setFit(items.length); }, [section.key, items.length]);
  useEffect(() => {
    if (isSmall || typeof window === 'undefined') return;
    const on = () => setFit(items.length);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [items.length, isSmall]);
  useEffect(() => {
    if (isSmall) return;
    const el = navRef.current;
    if (el && el.scrollWidth > el.clientWidth + 1 && fit > 0) setFit(fit - 1); // بيتقلص منيو منيو لحد ما الزحمة تتفك
  });
  const profile = <div className="shell-user">
    <ActionButton shape="legacy" reasonVisible={false} className="shell-user-btn" ariaLabel={'قائمة المستخدم: ' + me.user.name} aria-haspopup="menu" aria-expanded={user} onClick={(e) => { opener.current = e.currentTarget; setUser(o => !o); setOpenMenu(null); panelNav.dismiss(); }} label={<>
      <span className="avatar" aria-hidden="true">{me.user.name.trim().charAt(0)}</span>
      <span className="who"><span className="shell-user-name" title={me.user.name}>{me.user.name}</span><small>{ROLE_LABELS[me.user.role]}</small></span>
    </>} />
    <div className="shell-drop shell-user-menu" role="menu" aria-label={'قائمة المستخدم: ' + me.user.name} hidden={!user}>
      <div className="shell-user-menu-name" role="none" aria-hidden="true" dir="auto">{me.user.name}</div>
      <ActionButton shape="legacy" reasonVisible={false} role="menuitem" onClick={() => { setUser(false); onNavigate('account'); }} label={<>الملف الشخصي</>} />
      <ActionButton shape="legacy" reasonVisible={false} role="menuitem" onClick={() => { setUser(false); onNavigate('settings'); }} label={<>إعداداتي</>} />
      <ActionButton shape="legacy" reasonVisible={false} role="menuitem" className="danger" onClick={() => { setUser(false); onLogout(); }} label={<>تسجيل الخروج</>} />
    </div>
  </div>;
  // زر «الأقسام» الثابت: بيرجّع لصفحة الأقسام (#/launcher) من أي شاشة — مش بيفتح آخر صفحة ولا قائمة
  const sectionsButton = <ActionButton shape="legacy" reasonVisible={false} className="shell-home" ariaLabel="الأقسام" title="الأقسام" onClick={() => { setOpenMenu(null); panelNav.dismiss(); onNavigate('launcher'); }} label={<>
    <Icon name="home" size={19} /><span className="shell-home-label">الأقسام</span>
  </>} />;
  const matches = (item: MenuItem) => itemMatches(item, page, args);
  const topItem = (item: MenuItem) => {
    const active = matches(item);
    if (item.page) return <ActionButton shape="legacy" reasonVisible={false} key={secKey(item)} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined} onClick={() => go(item)} label={<>{item.label}</>} />;
    return <div className="shell-more" key={secKey(item)}>
      <ActionButton shape="legacy" reasonVisible={false} className={active ? 'active' : ''} aria-haspopup="menu" aria-expanded={openMenu === secKey(item)} onClick={(e) => { placeMenu(e.currentTarget); setOpenMenu(o => o === secKey(item) ? null : secKey(item)); }} label={<>{item.label}<span aria-hidden="true"> ▾</span></>} />
      <div className="shell-drop shell-drop-fixed" role="menu" hidden={openMenu !== secKey(item)} style={menuAt ? { top: menuAt.top, left: menuAt.left } : undefined}>
        {(item.children ?? []).map(child => <ActionButton shape="legacy" reasonVisible={false} role="menuitem" key={secKey(child)} className={matches(child) ? 'active' : ''} onClick={() => go(child)} label={<>{child.label}</>} />)}
      </div>
    </div>;
  };
  // منيوهات القسم الحالي بس (بند 1): بند من غير صب = رابط مباشر، بند ليه صب = منسدلة مستوى واحد،
  // والزيادة عن عرض الشريط بتتلمّ تحت «المزيد» — المجموعة فيها بتعرض ولادها مباشرة (مفيش مستويين متداخلين)
  const shown = isSmall ? items : items.slice(0, fit);
  const extra = isSmall ? [] : items.slice(fit);
  const moreKey = '__more';
  const desktopNav = <nav className="shell-menu" ref={navRef} aria-label={'قائمة ' + section.label}>
    {shown.map(topItem)}
    {extra.length > 0 && <div className="shell-more" key={moreKey}>
      <ActionButton shape="legacy" reasonVisible={false} className={extra.some(matches) ? 'active' : ''} aria-haspopup="menu" aria-expanded={openMenu === moreKey} onClick={(e) => { placeMenu(e.currentTarget); setOpenMenu(o => o === moreKey ? null : moreKey); }} label={<>المزيد<span aria-hidden="true"> ▾</span></>} />
      <div className="shell-drop shell-drop-fixed" role="menu" hidden={openMenu !== moreKey} style={menuAt ? { top: menuAt.top, left: menuAt.left } : undefined}>
        {extra.map(item => (item.page)
          ? <ActionButton shape="legacy" reasonVisible={false} role="menuitem" key={secKey(item)} className={matches(item) ? 'active' : ''} onClick={() => go(item)} label={<>{item.label}</>} />
          : <div className="shell-drop-group" key={secKey(item)} role="group" aria-label={item.label}>
              <span className="shell-drop-title">{item.label}</span>
              {(item.children ?? []).map(child => <ActionButton shape="legacy" reasonVisible={false} role="menuitem" key={secKey(child)} className={matches(child) ? 'active' : ''} onClick={() => go(child)} label={<>{child.label}</>} />)}
            </div>)}
      </div>
    </div>}
  </nav>;
  // موبايل: لوحة واحدة فيها مجموعات القسم قابلة للتوسيع (بند 2) — details/summary أصلية بلا حالة إضافية
  const mobilePanel = <div className="shell-panel" role="dialog" aria-label={'قائمة ' + section.label} hidden={!panel}>
    {items.map(item => (item.page)
      ? <ActionButton shape="legacy" reasonVisible={false} key={secKey(item)} className={matches(item) ? 'active' : ''} onClick={() => go(item)} label={<>{item.label}</>} />
      : <details className="shell-mgroup" key={secKey(item)} open={matches(item)}>
          <summary>{item.label}</summary>
          {(item.children ?? []).map(child => <ActionButton shape="legacy" reasonVisible={false} key={secKey(child)} className={matches(child) ? 'active' : ''} onClick={() => go(child)} label={<>{child.label}</>} />)}
        </details>)}
  </div>;
  // كل صفحات النظام في مكان واحد مخفي بصريًا: التنقّل المباشر (وشاشات المساعدة واختبارات التنقّل) بيلاقي أي صفحة
  // من غير ما يلف على الأقسام. مكرر الصفحة+التاب بيتعرض مرة واحدة (لوحة البيانات وفواتير العملاء نفس الشاشة).
  const seen = new Set<string>();
  const allPages = SECTIONS.flatMap(sec => visibleItems(me, sec)).flatMap(itemPages).filter(item => {
    const k = (item.page ?? '') + ':' + (item.args?.tab ?? '');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return <header className={launcher ? 'shell-bar launcher-bar' : 'shell-bar'} ref={bar}>
    {!launcher && <>{sectionsButton}
    <span className="shell-section-name" title={section.label}>{section.label}</span>
    {isSmall
      ? <ActionButton shape="legacy" reasonVisible={false} className="shell-panel-toggle" ariaLabel="القائمة" aria-haspopup="dialog" aria-expanded={panel} onClick={(e) => { opener.current = e.currentTarget; (panel ? panelNav.closePanel() : panelNav.openPanel('panel')); setOpenMenu(null); setUser(false); }} label={<><span className="shell-panel-icon"><Icon name="menu" size={19} /></span><span className="shell-panel-label">القائمة<span aria-hidden="true"> ▾</span></span></>} />
      : desktopNav}
    <nav className="shell-all-pages" aria-hidden="true">
      {allPages.map(item => item.page && <ActionButton shape="legacy" reasonVisible={false} key={secKey(item)} onClick={() => go(item)} label={<>{pageLabel(item.page)}</>} />)}
    </nav></>}
    <div className="shell-trailing">
      {!launcher && settings && <ActionButton shape="legacy" reasonVisible={false} className="shell-settings" onClick={() => go(settings)} ariaLabel={settings.label} title={settings.label} label={<><Icon name="gear" size={18} /></>} />}
      <NotificationBell me={me} onNavigate={(p) => { setUser(false); setOpenMenu(null); panelNav.dismiss(); onNavigate(p); }} />
      {profile}
      {assistant && <div className="shell-assistant-slot" onClickCapture={e => { if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return; setUser(false); setOpenMenu(null); panelNav.dismiss(); }}>{assistant}</div>}
    </div>
    {!launcher && isSmall && mobilePanel}
  </header>;
}

import { useEffect, useRef, useState } from 'react';
import { ROLE_LABELS, type Me } from '../api';
import { canOpenPage, type Page } from '../access';
import type { PageArgs } from '../hash-route';
import { Icon } from '../icons';
import { SECTIONS, sectionForRoute, sectionSettings, visibleItems, sameItem, type MenuItem } from './sections';
import { pageLabel } from '../Navigation';

// الشريط العلوي المشترك: أيقونة الرئيسية، اسم القسم، قائمة القسم الأفقية بالعنصر النشط،
// وقائمة المستخدم (الملف الشخصي / إعداداتي / تسجيل الخروج). القائمة نفسها جاية من sections.ts.
const secKey = (item: MenuItem) => item.page + ':' + (item.args?.tab ?? '');

export function ShellBar({ me, page, args, onNavigate, onLogout }: { me: Me; page: Page; args: PageArgs; onNavigate: (p: Page, a?: PageArgs) => void; onLogout: () => void }) {
  const section = sectionForRoute(page, args);
  const items = visibleItems(me, section);
  // قرار أحمد 4 ديسمبر 2026: مفيش «المزيد» ولا قائمة أقسام في النافبار — التنقل بين الأقسام من الرئيسية بس،
  // والشريط بيعرض أيقونة البيت + تبويبات القسم الحالي.
  const visible = items;
  const settings = sectionSettings(me, section);
  const [user, setUser] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => { setUser(false); }, [page, JSON.stringify(args)]); // التنقل بيقفل القوايم
  useEffect(() => {
    if (!user) return;
    const off = (e: MouseEvent) => { if (!bar.current?.contains(e.target as Node)) setUser(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [user]);
  useEffect(() => { setOpenMenu(null); }, [page, JSON.stringify(args)]);
  useEffect(() => {
    if (!openMenu) return;
    const off = (e: MouseEvent) => { if (!bar.current?.contains(e.target as Node)) setOpenMenu(null); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [openMenu]);
  const go = (item: MenuItem) => { setUser(false); setOpenMenu(null); onNavigate(item.page, item.args); };
  const navFallback = <nav className="shell-menu" aria-label={'قائمة ' + section.label}>
    {visible.map(item => <button type="button" key={item.label} className={sameItem(item, page, args) ? 'active' : ''} aria-current={sameItem(item, page, args) ? 'page' : undefined} onClick={() => go(item)}>{item.label}</button>)}
  </nav>;
  // نافبار أودو 19 بقى الشريط الافتراضي (قرار أحمد 4 ديسمبر 2026). ?owl=0 بيرجّع الشريط القديم للمقارنة بس
  // في jsdom الجزيرة مش بتتركب (Owl + استيراد ديناميكي)، فالاختبارات بتشتغل على شريط React القديم
  // matchMedia مش موجود في jsdom: بنرجع لعرض الشاشة، وبنحمي الاستخدام نفسه
  // ارتفاع الشريط الفعلي: على الموبايل بيلف سطرين، والـsticky تحته (شريط التحكم ورأس الجدول) لازم يتبع الارتفاع الجديد.
  useEffect(() => {
    const el = bar.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--shell-bar-h', el.offsetHeight + 'px'));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const [isSmall, setIsSmall] = useState(() => typeof window !== 'undefined'
    && (typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 900px)').matches : window.innerWidth < 900));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 900px)');
    const on = () => setIsSmall(mq.matches);
    on(); mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // الموبايل بيرجع للشريط القديم (بيت + تابات القسم الحالي): جزيرة أودو في المقاس الصغير بتخفي 4 أقسام
  // ومفيش فيها بيت (ملاحظة أحمد 5 ديسمبر: «البيت على اليمين والمنيوز بتاعة القسم»).
  const profile = <div className="shell-user">
    <button type="button" className="shell-user-btn" aria-haspopup="menu" aria-expanded={user} onClick={() => setUser(o => !o)}>
      <span className="avatar" aria-hidden="true">{me.user.name.trim().charAt(0)}</span>
      <span className="who">{me.user.name}<small>{ROLE_LABELS[me.user.role]}</small></span>
    </button>
    <div className="shell-drop shell-user-menu" role="menu" hidden={!user}>
      <button type="button" role="menuitem" onClick={() => { setUser(false); onNavigate('account'); }}>الملف الشخصي</button>
      <button type="button" role="menuitem" onClick={() => { setUser(false); onNavigate('settings'); }}>إعداداتي</button>
      <button type="button" role="menuitem" className="danger" onClick={() => { setUser(false); onLogout(); }}>تسجيل الخروج</button>
    </div>
  </div>;
  // صفحة الأقسام (طلب أحمد): شريط رفيع بلون البراند، مفيش منيو ولا أيقونة بيت ولا اسم قسم، البروفايل بس على اليمين
  if (page === 'launcher') return <header className="shell-bar launcher-bar" ref={bar}>
    <div className="shell-trailing">{profile}</div>
  </header>;
  // شل واحد في كل المقاسات (قرار المنسق 5 ديسمبر): موبايل = بيت + تابات القسم المفتوح،
  // ديسكتوب = بيت + دروداون لكل قسم بشكل مطابق لشريط أودو (نفس اللون والارتفاع وترتيب العناصر).
  // مفيش جزيرة أودو خالص: قوايمها كانت معتمدة على خدمة popover الـstub فمكانت بتفتحش على الديسكتوب.
  const sectionNav = isSmall ? navFallback : <nav className="shell-menu shell-sections" aria-label="أقسام النظام">
    {SECTIONS.map(sec => {
      const its = visibleItems(me, sec);
      const active = sec.key === section.key;
      // قسم من غير بنود مسموحة: بيتعرض بس لو صفحته الأساسية مسموحة، وإلا مبيتعرضش خالص
      if (!its.length) return canOpenPage(me, sec.home) ? <button type="button" key={sec.key} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined} onClick={() => onNavigate(sec.home)}>{sec.label}</button> : null;
      return <div className="shell-more" key={sec.key}>
        <button type="button" className={active ? 'active' : ''} aria-haspopup="menu" aria-expanded={openMenu === sec.key} onClick={() => setOpenMenu(o => o === sec.key ? null : sec.key)}>{sec.label}<span aria-hidden="true"> ▾</span></button>
        <div className="shell-drop" role="menu" hidden={openMenu !== sec.key}>
          {its.map(it => <button type="button" role="menuitem" key={secKey(it)} className={sameItem(it, page, args) ? 'active' : ''} onClick={() => go(it)}>{it.label}</button>)}
        </div>
      </div>;
    })}
  </nav>;
  return <header className="shell-bar" ref={bar}>
    {/* زرار البيت على الديسكتوب كمان (طلب أحمد 5 ديسمبر): أول عنصر على اليمين جنب الشعار، بيروح على صفحة الأقسام */}
    <button type="button" className="shell-home" aria-label="الرئيسية" title="الرئيسية" onClick={() => onNavigate('launcher')}><Icon name="home" size={19} /></button>
    {/* صفحة الأقسام (#/launcher) مالهاش تابات أقسام ولا اسم قسم فوقها (طلب أحمد 4 ديسمبر) */}
    {isSmall && <span className="shell-section-name">{section.label}</span>}
    {sectionNav}
    {/* كل صفحات النظام في مكان واحد مخفي بصريًا: التنقّل المباشر (وشاشات المساعدة واختبارات التنقّل) بيلاقي أي صفحة من غير ما يلف على الأقسام */}
    <nav className="shell-all-pages" aria-hidden="true">
      {SECTIONS.flatMap(sec => visibleItems(me, sec)).map(item => <button type="button" key={secKey(item)} onClick={() => go(item)}>{pageLabel(item.page)}</button>)}
    </nav>
    <div className="shell-trailing">
      {settings && <button type="button" className="shell-settings" onClick={() => go(settings)} aria-label={settings.label} title={settings.label}><Icon name="gear" size={18} /></button>}
      {profile}
    </div>
  </header>;
}

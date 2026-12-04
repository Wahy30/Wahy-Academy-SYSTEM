import { useEffect, useRef, useState } from 'react';
import { ROLE_LABELS, type Me } from '../api';
import type { Page } from '../access';
import type { PageArgs } from '../hash-route';
import { Icon } from '../icons';
import { SECTIONS, sectionForRoute, sectionSettings, visibleItems, sameItem, type MenuItem } from './sections';
import { pageLabel } from '../Navigation';

// الشريط العلوي المشترك: أيقونة الرئيسية، اسم القسم، قائمة القسم الأفقية بالعنصر النشط،
// وقائمة المستخدم (الملف الشخصي / إعداداتي / تسجيل الخروج). القائمة نفسها جاية من sections.ts.
const MAX_VISIBLE = 6;
const secKey = (item: MenuItem) => item.page + ':' + (item.args?.tab ?? '');

export function ShellBar({ me, page, args, onNavigate, onLogout }: { me: Me; page: Page; args: PageArgs; onNavigate: (p: Page, a?: PageArgs) => void; onLogout: () => void }) {
  const section = sectionForRoute(page, args);
  const items = visibleItems(me, section);
  // عدد العناصر الظاهرة بيتحدد بعرض الشاشة: الموبايل بياخد عنصرين والباقي في «المزيد» (مفيش سحب أفقي مخفي)
  const [maxVisible, setMaxVisible] = useState(() => (typeof window !== 'undefined' && window.innerWidth < 700 ? 2 : MAX_VISIBLE));
  useEffect(() => {
    const on = () => setMaxVisible(window.innerWidth < 700 ? 2 : MAX_VISIBLE);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const visible = items.slice(0, maxVisible);
  const overflow = items.slice(maxVisible);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const [dropPos, setDropPos] = useState<{ top: number; left: number } | null>(null);
  const settings = sectionSettings(me, section);
  const [more, setMore] = useState(false);
  const [apps, setApps] = useState(false);
  const [user, setUser] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => { setMore(false); setUser(false); setApps(false); }, [page, JSON.stringify(args)]); // التنقل بيقفل القوايم
  useEffect(() => {
    if (!more && !user) return;
    const off = (e: MouseEvent) => { if (!bar.current?.contains(e.target as Node)) { setMore(false); setUser(false); } };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [more, user]);
  const go = (item: MenuItem) => { setMore(false); setUser(false); onNavigate(item.page, item.args); };
  return <header className="shell-bar" ref={bar}>
    <div className="shell-apps">
      <button type="button" className="shell-home" aria-label="الأقسام" title="الأقسام" aria-haspopup="menu" aria-expanded={apps} onClick={() => setApps(o => !o)}><Icon name="menu" size={19} /></button>
      <div className="shell-drop shell-apps-menu" role="menu" hidden={!apps}>
        {SECTIONS.filter(sec => visibleItems(me, sec).length > 0).map(sec => <button type="button" role="menuitem" key={sec.key} className={sec.key === section.key ? 'active' : ''} onClick={() => { setApps(false); onNavigate(sec.home); }}>{sec.label}</button>)}
      </div>
    </div>
    <button type="button" className="shell-home" aria-label="الرئيسية" title="الرئيسية" onClick={() => onNavigate('home')}><Icon name="home" size={19} /></button>
    <span className="shell-section-name">{section.label}</span>
    <nav className="shell-menu" aria-label={'قائمة ' + section.label}>
      {visible.map(item => <button type="button" key={item.label} className={sameItem(item, page, args) ? 'active' : ''} aria-current={sameItem(item, page, args) ? 'page' : undefined} onClick={() => go(item)}>{item.label}</button>)}
      {overflow.length > 0 && <div className="shell-more">
        <button type="button" ref={moreBtn} aria-haspopup="menu" aria-expanded={more} onClick={() => { const r = moreBtn.current?.getBoundingClientRect(); setDropPos(r ? { top: r.bottom + 4, left: Math.max(8, r.left - 120) } : null); setMore(o => !o); }}>المزيد</button>
      </div>}
    </nav>
    {/* «المزيد» بره القائمة القابلة للسحب: قائمة ثابتة على الشاشة عشان ما تتقصش */}
    {overflow.length > 0 && <div className="shell-drop shell-more-menu" role="menu" hidden={!more} style={dropPos ? { top: dropPos.top, left: dropPos.left } : undefined}>{overflow.map(item => <button type="button" role="menuitem" key={item.label} className={sameItem(item, page, args) ? 'active' : ''} onClick={() => go(item)}>{item.label}</button>)}</div>}
    {/* كل صفحات النظام في مكان واحد مخفي بصريًا: التنقّل المباشر (وشاشات المساعدة واختبارات التنقّل) بيلاقي أي صفحة من غير ما يلف على الأقسام */}
    <nav className="shell-all-pages" aria-hidden="true">
      {SECTIONS.flatMap(sec => visibleItems(me, sec)).map(item => <button type="button" key={secKey(item)} onClick={() => go(item)}>{pageLabel(item.page)}</button>)}
    </nav>
    <div className="shell-trailing">
      {settings && <button type="button" className="shell-settings" onClick={() => go(settings)} aria-label={settings.label} title={settings.label}><Icon name="gear" size={18} /></button>}
      <div className="shell-user">
        <button type="button" className="shell-user-btn" aria-haspopup="menu" aria-expanded={user} onClick={() => setUser(o => !o)}>
          <span className="avatar" aria-hidden="true">{me.user.name.trim().charAt(0)}</span>
          <span className="who">{me.user.name}<small>{ROLE_LABELS[me.user.role]}</small></span>
        </button>
        <div className="shell-drop shell-user-menu" role="menu" hidden={!user}>
          <button type="button" role="menuitem" onClick={() => { setUser(false); onNavigate('account'); }}>الملف الشخصي</button>
          <button type="button" role="menuitem" onClick={() => { setUser(false); onNavigate('settings'); }}>إعداداتي</button>
          <button type="button" role="menuitem" className="danger" onClick={() => { setUser(false); onLogout(); }}>تسجيل الخروج</button>
        </div>
      </div>
    </div>
  </header>;
}

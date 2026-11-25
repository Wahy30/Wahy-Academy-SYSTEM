import { useCallback, useEffect, useRef, useState } from 'react';
import { advanceApiSession, api, onSessionExpired, ROLE_LABELS, type Me } from './api';
import { accessKey, can, canOpenPage, PAGES, type Page } from './access';
import { Login } from '../modules/core/ui/Login';
import { Users } from '../modules/core/ui/Users';
import { Settings } from '../modules/core/ui/Settings';
import { Account } from '../modules/core/ui/Account';
import { Imports } from '../modules/imports/ui/Imports';

function PageContent({ page, me, refresh }: { page: Page; me: Me; refresh: () => void }) {
  switch (page) {
    case 'home': return <p>أهلًا {me.user.name}. باقي الشاشات بتيجي مع الوحدات الجاية.</p>;
    // Guarded route placeholders only; actual sales screens land in the next commit.
    case 'families': return <section><h2>الأسر والعملاء</h2><p className="hint">الشاشة لسه مش جاهزة.</p></section>;
    case 'pipeline': return <section><h2>مراحل المبيعات</h2><p className="hint">الشاشة لسه مش جاهزة.</p></section>;
    case 'users': return <Users meId={me.user.id} />;
    case 'settings': return <Settings canEdit={can(me, 'settings.manage')} />;
    case 'account': return <Account me={me} onChanged={refresh} />;
    case 'imports': return <Imports userId={me.user.id} />;
  }
}
function SessionShell({ me, refresh, logout }: { me: Me; refresh: () => void; logout: () => void }) {
  const [page, setPage] = useState<Page>('home');
  return <div className="shell">
    <header className="topbar">
      <img src="/logo.jpg" alt="" className="logo-sm" />
      <nav aria-label="القائمة الرئيسية">{PAGES.filter(p => canOpenPage(me, p.key)).map(p => <button type="button" key={p.key} className={page === p.key ? 'active' : ''} aria-current={page === p.key ? 'page' : undefined} onClick={() => setPage(p.key)}>{p.label}</button>)}</nav>
      <span className="who">{me.user.name} · {ROLE_LABELS[me.user.role]}</span>
      <button type="button" className="link" onClick={logout}>خروج</button>
    </header>
    <main>{canOpenPage(me, page) ? <PageContent key={accessKey(me) + ':' + page} page={page} me={me} refresh={refresh} /> : <p role="alert">الصفحة مش متاحة لحسابك.</p>}</main>
  </div>;
}
export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined), [loggingOut, setLoggingOut] = useState(false);
  const current = useRef<Me | null | undefined>(undefined), epoch = useRef(0), logoutPending = useRef(false);
  const commitSession = useCallback((next: Me | null) => {
    const old = current.current;
    if (old?.user.id !== next?.user.id || (old && next && accessKey(old) !== accessKey(next))) advanceApiSession();
    current.current = next; setMe(next);
  }, []);
  const refresh = useCallback(() => {
    if (logoutPending.current) return;
    const seq = ++epoch.current;
    void api<Me>('GET', '/auth/me').then(next => { if (seq === epoch.current) commitSession(next); }, () => { if (seq === epoch.current) commitSession(null); });
  }, [commitSession]);
  useEffect(() => {
    const off = onSessionExpired(() => { epoch.current++; commitSession(null); });
    const focus = () => { if (current.current) refresh(); };
    window.addEventListener('focus', focus); refresh();
    return () => { epoch.current++; off(); window.removeEventListener('focus', focus); };
  }, [refresh, commitSession]);
  const logout = async () => {
    if (logoutPending.current) return;
    logoutPending.current = true; epoch.current++; advanceApiSession(); setLoggingOut(true);
    await api('POST', '/auth/logout').catch(() => null);
    commitSession(null); logoutPending.current = false; setLoggingOut(false);
  };
  if (loggingOut) return <main role="status">جاري تسجيل الخروج…</main>;
  if (me === undefined) return <main role="status">جاري التحميل…</main>;
  if (me === null) return <Login onDone={refresh} />;
  return <SessionShell key={me.user.id} me={me} refresh={refresh} logout={() => void logout()} />;
}

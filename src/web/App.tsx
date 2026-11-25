import { useCallback, useEffect, useState } from 'react';
import { api, ROLE_LABELS, type Me } from './api';
import { Login } from '../modules/core/ui/Login';
import { Users } from '../modules/core/ui/Users';
import { Settings } from '../modules/core/ui/Settings';
import { Account } from '../modules/core/ui/Account';
import { Imports } from '../modules/imports/ui/Imports';

// قرار المالك: الـ API على نفس الدومين (same-origin /api) — مفيش base URL ولا CORS.
type Page = 'home' | 'users' | 'settings' | 'account' | 'imports';

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [page, setPage] = useState<Page>('home');
  const [loggingOut, setLoggingOut] = useState(false);

  const refresh = useCallback(() => {
    // أي خطأ (401 أو شبكة) = شاشة الدخول.
    api<Me>('GET', '/auth/me').then(setMe, () => setMe(null));
  }, []);
  useEffect(refresh, [refresh]);

  if (me === undefined) return <main>جاري التحميل…</main>;
  if (me === null) return <Login onDone={refresh} />;

  const can = (p: string) => me.permissions.includes(p);
  const canImport = !loggingOut && can('imports.manage') && (me.user.role === 'owner' || me.user.role === 'admin');
  const logout = async () => {
    setLoggingOut(true);
    setPage('home');
    await api('POST', '/auth/logout').catch(() => null);
    setMe(null);
    setPage('home');
    setLoggingOut(false);
  };
  const nav: [Page, string, boolean][] = [
    ['home', 'الرئيسية', true],
    ['users', 'المستخدمين', can('users.manage')],
    ['settings', 'الإعدادات', true],
    ['imports', 'الاستيراد', canImport],
    ['account', 'حسابي', true],
  ];

  return (
    <div className="shell">
      <header className="topbar">
        <img src="/logo.jpg" alt="" className="logo-sm" />
        <nav>
          {nav
            .filter(([, , ok]) => ok)
            .map(([key, label]) => (
              <button type="button" key={key} className={page === key ? 'active' : ''} onClick={() => setPage(key)}>
                {label}
              </button>
            ))}
        </nav>
        <span className="who">
          {me.user.name} · {ROLE_LABELS[me.user.role]}
        </span>
        <button type="button" className="link" onClick={() => void logout()}>
          خروج
        </button>
      </header>
      <main>
        {page === 'home' && <p>أهلًا {me.user.name}. باقي الشاشات بتيجي مع الوحدات الجاية.</p>}
        {page === 'users' && <Users meId={me.user.id} />}
        {page === 'settings' && <Settings canEdit={can('settings.manage')} />}
        {page === 'account' && <Account me={me} onChanged={refresh} />}
        {page === 'imports' && canImport && <Imports userId={me.user.id} key={me.user.id} />}
      </main>
    </div>
  );
}

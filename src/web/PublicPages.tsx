// المرحلة ٤: صفحات عامة لولي الأمر (من غير حساب موظف): إلغاء إيميلات المتابعة، وبوابة ولي الأمر.
// الأهالي في أمريكا ← الصفحات دي إنجليزي. التوكن بيتشال من شريط العنوان أول ما الصفحة تفتح.
import { useEffect, useState } from 'react';
import { clearLogoutPending, hasLogoutPending, markLogoutPending } from './logout-pending';

async function post(path: string, body: unknown): Promise<{ ok: boolean; status: number; json: any }> {
  try {
    const r = await fetch('/api' + path, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: r.ok, status: r.status, json: await r.json().catch(() => null) };
  } catch { return { ok: false, status: 0, json: null }; }
}
function takeToken(): string | null {
  const t = new URLSearchParams(window.location.search).get('t');
  window.history.replaceState(null, '', window.location.pathname);
  return t;
}
const Shell = ({ children }: { children: React.ReactNode }) => <main className="public-page" dir="ltr" lang="en">
  <header className="sidebar-brand"><img src="/logo.jpg" alt="" /><div><strong>Wahy Academy</strong></div></header>{children}</main>;

export function Unsubscribe() {
  const [t] = useState(takeToken), [state, setState] = useState<'ready' | 'busy' | 'done' | 'bad'>(t ? 'ready' : 'bad');
  const go = async () => { setState('busy'); const r = await post('/email/unsubscribe', { t }); setState(r.ok ? 'done' : 'bad'); };
  return <Shell>
    {state === 'done' ? <p role="status">You will not receive follow-up emails from us anymore. Messages about your existing classes and payments may still reach you.</p>
      : state === 'bad' ? <p role="alert">This link is not valid. Reply to any of our emails and we will remove you by hand.</p>
      : <><p>Stop follow-up emails from Wahy Academy?</p><button type="button" disabled={state === 'busy'} onClick={() => void go()}>Unsubscribe</button></>}
  </Shell>;
}

type MeView = { parent_first_name: string; timezone: string | null; children: { first_name: string }[]; lessons: { starts_at: string; duration_min: number; child: string; teacher: string }[];
  invoices: { period_start: string; period_end: string; due_date: string | null; currency: string; total: number; balance: number; pay_url: string | null }[];
  reports: { month: string; child: string; memorized_from: string | null; memorized_to: string | null; rating: number | null; surah_completed: boolean }[] };
const money = (minor: number, c: string) => (c === 'USD' ? '$' : c + ' ') + (minor / 100).toFixed(2);

export function Portal() {
  const [token] = useState(takeToken);
  const [view, setView] = useState<MeView | null>(null), [state, setState] = useState<'loading' | 'signin' | 'sent' | 'ready' | 'off' | 'error' | 'badlink' | 'logoutpending'>('loading'), [email, setEmail] = useState('');
  const [logoutBusy, setLogoutBusy] = useState(false), [logoutFailed, setLogoutFailed] = useState(false);
  const load = async () => {
    try {
      const r = await fetch('/api/portal/me', { credentials: 'same-origin', cache: 'no-store' });
      if (r.status === 404) return setState('off');
      if (!r.ok) return setState('signin');
      setView(await r.json()); setState('ready');
    } catch { setState('error'); }
  };
  const boot = async () => {
    if (hasLogoutPending('portal')) { // خروج معلّق ← يتعاد الأول؛ لو فشل بنوقف زي شاشة الموظفين (مراجعة F2) ومابنكملش verify ولا تحميل بيانات
      const p = await post('/portal/logout', {});
      if (p.ok || p.status === 401) clearLogoutPending('portal');
      else return setState('logoutpending');
    }
    if (token) {
      const r = await post('/portal/verify', { t: token });
      if (r.status === 404) return setState('off');
      if (!r.ok) { await post('/portal/logout', {}); return setState('badlink'); } // لينك بايظ ← منعرضش بيانات أي جلسة قديمة
    }
    await load();
  };
  useEffect(() => { void boot(); }, []);
  const ask = async () => { const r = await post('/portal/login', { email: email.trim() }); setState(r.status === 404 ? 'off' : r.ok ? 'sent' : 'error'); };
  const out = async () => {
    if (logoutBusy) return;
    setLogoutBusy(true); setLogoutFailed(false); markLogoutPending('portal');
    const r = await post('/portal/logout', {});
    if (r.ok || r.status === 401) { clearLogoutPending('portal'); setView(null); setState('signin'); } // 401 = الجلسة أصلًا منتهية
    else setLogoutFailed(true); // الطلب فشل ← البيانات تفضل ظاهرة مع تنبيه، مش «سجّلت خروجك»
    setLogoutBusy(false);
  };
  const tz = view?.timezone ?? undefined;
  const when = (iso: string) => { try { return new Date(iso).toLocaleString('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return iso; } };
  return <Shell>
    {state === 'loading' && <p role="status">Loading…</p>}
    {state === 'off' && <p>The family page is not available yet.</p>}
    {state === 'error' && <p role="alert">Something went wrong. Please try again.</p>}
    {state === 'logoutpending' && <>
      <p role="alert">Could not sign you out. Check your connection and try again.</p>
      <button type="button" onClick={() => { setState('loading'); void boot(); }}>Retry</button>
      <button type="button" onClick={() => { clearLogoutPending('portal'); setState('loading'); void boot(); }}>Stay signed in</button></>}
    {state === 'badlink' && <><p role="alert">This link is not valid or has expired. Request a new link.</p>
      <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>
      <label>Email <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} autoComplete="email" /></label>
      <button type="submit">Send me a link</button></form></>}
    {state === 'signin' && <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>
      <p>Enter the email you gave the academy. We will send you a sign-in link.</p>
      <label>Email <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} autoComplete="email" /></label>
      <button type="submit">Send me a link</button></form>}
    {state === 'sent' && <p role="status">If this email is on file, a sign-in link is on its way. It works once, for 30 minutes.</p>}
    {state === 'ready' && view && <>
      <h1>Assalamu alaikum {view.parent_first_name}</h1>
      <section><h2>Upcoming classes</h2>{view.lessons.length ? <ul>{view.lessons.map((l, i) => <li key={i}>{when(l.starts_at)} · {l.child} · {l.duration_min} min{l.teacher ? ' · ' + l.teacher : ''}</li>)}</ul> : <p>No classes in the next two weeks.</p>}</section>
      <section><h2>Invoices</h2>{view.invoices.length ? <ul>{view.invoices.map((i, k) => <li key={k}>{i.period_start} to {i.period_end} · balance {money(i.balance, i.currency)}{i.due_date ? ' · due ' + i.due_date : ''}{i.pay_url && <> · <a href={i.pay_url} target="_blank" rel="noreferrer noopener">Pay with PayPal</a></>}</li>)}</ul> : <p>Nothing due. Thank you!</p>}</section>
      <section><h2>Progress reports</h2>{view.reports.length ? <ul>{view.reports.map((r, k) => <li key={k}>{r.month} · {r.child}{r.memorized_from ? ` · ${r.memorized_from}${r.memorized_to ? ' to ' + r.memorized_to : ''}` : ''}{r.rating ? ` · ${r.rating}/5` : ''}{r.surah_completed ? ' · completed a surah' : ''}</li>)}</ul> : <p>No reports yet.</p>}</section>
      {logoutFailed && <p role="alert">Could not sign you out. Check your connection and try again.</p>}
      <button type="button" disabled={logoutBusy} onClick={() => void out()}>Sign out</button>
    </>}
  </Shell>;
}

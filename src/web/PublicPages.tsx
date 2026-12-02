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
const Shell = ({ children, ar = false }: { children: React.ReactNode; ar?: boolean }) => <main className="public-page" dir={ar ? 'rtl' : 'ltr'} lang={ar ? 'ar' : 'en'}>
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
  const when = (iso: string) => { try { return new Date(iso).toLocaleString('ar-u-nu-latn', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return iso; } };
  return <Shell ar>
    {state === 'loading' && <p role="status">جاري التحميل…</p>}
    {state === 'off' && <p>صفحة الأسرة غير متاحة حتى الآن.</p>}
    {state === 'error' && <p role="alert">حدث خطأ. حاول مرة أخرى.</p>}
    {state === 'logoutpending' && <>
      <p role="alert">تعذّر تسجيل الخروج. تأكد من الاتصال وحاول مرة أخرى.</p>
      <button type="button" onClick={() => { setState('loading'); void boot(); }}>إعادة المحاولة</button>
      <button type="button" onClick={() => { clearLogoutPending('portal'); setState('loading'); void boot(); }}>ابقَ مسجّلًا</button></>}
    {state === 'badlink' && <><p role="alert">الرابط غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا.</p>
      <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>
      <label>البريد الإلكتروني <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} autoComplete="email" /></label>
      <button type="submit">أرسل لي رابطًا</button></form></>}
    {state === 'signin' && <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>
      <p>اكتب البريد الإلكتروني الذي سجّلته لدى الأكاديمية، وسنرسل لك رابط دخول.</p>
      <label>البريد الإلكتروني <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} autoComplete="email" /></label>
      <button type="submit">أرسل لي رابطًا</button></form>}
    {state === 'sent' && <p role="status">إذا كان هذا البريد مسجّلًا لدينا فسيصلك رابط دخول. الرابط يعمل مرة واحدة لمدة ٣٠ دقيقة.</p>}
    {state === 'ready' && view && <>
      <h1>السلام عليكم <bdi>{view.parent_first_name}</bdi></h1>
      <section><h2>الأبناء</h2>{view.children.length ? <ul>{view.children.map((ch, i) => <li key={i}><bdi>{ch.first_name}</bdi></li>)}</ul> : <p>لا يوجد أبناء مسجّلون.</p>}</section>
      <section><h2>الحصص القادمة</h2>{view.lessons.length ? <ul>{view.lessons.map((l, i) => <li key={i}><bdi>{when(l.starts_at)}</bdi> · <bdi>{l.child}</bdi>{l.teacher ? <> · مع <bdi>{l.teacher}</bdi></> : null} · <bdi>{l.duration_min}</bdi> دقيقة</li>)}</ul> : <p>لا توجد حصص في الأسبوعين القادمين.</p>}</section>
      <section><h2>الفواتير</h2>{view.invoices.length ? <ul>{view.invoices.map((i, k) => <li key={k}>من <bdi dir="ltr">{i.period_start}</bdi> إلى <bdi dir="ltr">{i.period_end}</bdi> · المتبقي <bdi dir="ltr">{money(i.balance, i.currency)}</bdi>{i.due_date ? <> · الاستحقاق <bdi dir="ltr">{i.due_date}</bdi></> : null}{i.pay_url && <> · <a href={i.pay_url} target="_blank" rel="noreferrer noopener">الدفع عبر PayPal</a></>}</li>)}</ul> : <p>لا مبالغ مستحقة. شكرًا لك!</p>}</section>
      <section><h2>تقارير التقدّم</h2>{view.reports.length ? <ul>{view.reports.map((r, k) => <li key={k}><bdi dir="ltr">{r.month}</bdi> · <bdi>{r.child}</bdi>{r.memorized_from ? <> · الحفظ من <bdi>{r.memorized_from}</bdi>{r.memorized_to ? <> إلى <bdi>{r.memorized_to}</bdi></> : null}</> : null}{r.rating ? <> · التقييم <bdi dir="ltr">{r.rating}/5</bdi></> : null}{r.surah_completed ? ' · أتمّ سورة' : ''}</li>)}</ul> : <p>لا توجد تقارير بعد.</p>}</section>
      {logoutFailed && <p role="alert">تعذّر تسجيل الخروج. تأكد من الاتصال وحاول مرة أخرى.</p>}
      <button type="button" disabled={logoutBusy} onClick={() => void out()}>تسجيل الخروج</button>
    </>}
  </Shell>;
}

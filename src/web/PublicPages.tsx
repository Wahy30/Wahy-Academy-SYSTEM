// المرحلة ٤: صفحات عامة لولي الأمر (من غير حساب موظف): إلغاء إيميلات المتابعة، وبوابة ولي الأمر.
// الأهالي في أمريكا ← الصفحات دي إنجليزي. التوكن بيتشال من شريط العنوان أول ما الصفحة تفتح.
import { useEffect, useState } from 'react';
import { addDays } from '../shared/time';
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
type Branding = { name: string; name_en: string; logo_url: string };
function useBranding(): Branding { // اللوجو والاسم من بيانات الأكاديمية في الإعدادات — نفس مصدر الفاتورة (الافتراضي الشعار الشفاف /logo.png)
  const [b, setB] = useState<Branding>({ name: '', name_en: '', logo_url: '/logo.png' });
  useEffect(() => {
    const ac = new AbortController();
    fetch('/api/portal/branding', { credentials: 'same-origin', cache: 'no-store', signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && typeof j.logo_url === 'string' && j.logo_url.startsWith('/') && !j.logo_url.startsWith('//') && !ac.signal.aborted) setB({ name: String(j.name ?? ''), name_en: String(j.name_en ?? ''), logo_url: j.logo_url }); })
      .catch(() => { /* الفشل يسيب الافتراضي */ });
    return () => ac.abort();
  }, []);
  return b;
}
const Shell = ({ children, ar = false, extra }: { children: React.ReactNode; ar?: boolean; extra?: React.ReactNode }) => {
  const b = useBranding();
  return <main className="public-page" dir={ar ? 'rtl' : 'ltr'} lang={ar ? 'ar' : 'en'}>
    <header className="sidebar-brand"><img src={b.logo_url} alt="" /><div><strong>{b.name_en || b.name || 'Wahy Academy'}</strong></div>{extra}</header>{children}</main>;
};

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

const LANG_KEY = 'wahy_portal_lang';
type Lang = 'en' | 'ar';
const readLang = (): Lang => { try { return localStorage.getItem(LANG_KEY) === 'ar' ? 'ar' : 'en'; } catch { return 'en'; } };
const TXT = {
  en: { loading: 'Loading…', off: 'The family page is not available yet.', error: 'Something went wrong. Please try again.', outFail: 'Could not sign out. Check your connection and try again.', retry: 'Try again', stay: 'Stay signed in',
    badlink: 'This link is not valid or has expired. Request a new one.', email: 'Email', send: 'Email me a link', signin: 'Enter the email you registered with the academy and we will send you a sign-in link.',
    sent: 'If this email is registered with us, a sign-in link is on its way. The link works once and lasts 30 minutes.', hello: 'Assalamu alaikum', kids: 'Children', noKids: 'No children registered.',
    lessons: 'Upcoming lessons', noLessons: 'No lessons in the next two weeks.', with: 'with', min: 'min', invoices: 'Invoices', from: 'From', to: 'to', balance: 'balance', due: 'Due', pay: 'Pay with PayPal', noInv: 'Nothing due. Thank you!',
    reports: 'Progress reports', memFrom: 'Memorized from', memTo: 'to', rating: 'Rating', surah: 'Completed a surah', noRep: 'No reports yet.', out: 'Sign out', switchTo: 'العربية', locale: 'en-US' },
  ar: { loading: 'جاري التحميل…', off: 'صفحة الأسرة غير متاحة حتى الآن.', error: 'حدث خطأ. حاول مرة أخرى.', outFail: 'تعذّر تسجيل الخروج. تأكد من الاتصال وحاول مرة أخرى.', retry: 'إعادة المحاولة', stay: 'ابقَ مسجّلًا',
    badlink: 'الرابط غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا.', email: 'البريد الإلكتروني', send: 'أرسل لي رابطًا', signin: 'اكتب البريد الإلكتروني الذي سجّلته لدى الأكاديمية، وسنرسل لك رابط دخول.',
    sent: 'إذا كان هذا البريد مسجّلًا لدينا فسيصلك رابط دخول. الرابط يعمل مرة واحدة لمدة ٣٠ دقيقة.', hello: 'السلام عليكم', kids: 'الأبناء', noKids: 'لا يوجد أبناء مسجّلون.',
    lessons: 'الحصص القادمة', noLessons: 'لا توجد حصص في الأسبوعين القادمين.', with: 'مع', min: 'دقيقة', invoices: 'الفواتير', from: 'من', to: 'إلى', balance: 'المتبقي', due: 'الاستحقاق', pay: 'الدفع عبر PayPal', noInv: 'لا مبالغ مستحقة. شكرًا لك!',
    reports: 'تقارير التقدّم', memFrom: 'الحفظ من', memTo: 'إلى', rating: 'التقييم', surah: 'أتمّ سورة', noRep: 'لا توجد تقارير بعد.', out: 'تسجيل الخروج', switchTo: 'English', locale: 'ar-u-nu-latn' },
} as const;

export function Portal() {
  const [token] = useState(takeToken), [lang, setLang] = useState<Lang>(readLang), t = TXT[lang];
  useEffect(() => { // the page language and direction follow the choice for screen readers and the browser; restored when leaving the portal
    const d = document.documentElement, prev = { lang: d.getAttribute('lang'), dir: d.getAttribute('dir') };
    d.setAttribute('lang', lang); d.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    return () => { for (const [k, v] of Object.entries(prev)) { if (v === null) d.removeAttribute(k); else d.setAttribute(k, v); } };
  }, [lang]);
  const pick = (l: Lang) => { setLang(l); try { localStorage.setItem(LANG_KEY, l); } catch { /* private mode: the choice just is not remembered */ } };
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
      if (!r.ok) { await post('/portal/logout', {}); return setState('badlink'); } // رابط بايظ ← منعرضش بيانات أي جلسة قديمة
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
  const day = (d: string | null) => { if (!d) return ''; try { return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { timeZone: 'UTC', dateStyle: 'long' }).format(new Date(d + 'T00:00:00.000Z')); } catch { return d; } }; // Gemini 123: نفس الشكل الطويل «20 فبراير 2027»
  const when = (iso: string) => { try { return new Date(iso).toLocaleString(t.locale, { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return iso; } };
  const emailField = <label>{t.email} <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} autoComplete="email" /></label>;
  return <Shell ar={lang === 'ar'} extra={<button type="button" className="lang-switch" data-lang-switch lang={lang === 'ar' ? 'en' : 'ar'} onClick={() => pick(lang === 'ar' ? 'en' : 'ar')}>{t.switchTo}</button>}>
    {state === 'loading' && <p role="status">{t.loading}</p>}
    {state === 'off' && <p>{t.off}</p>}
    {state === 'error' && <p role="alert">{t.error}</p>}
    {state === 'logoutpending' && <>
      <p role="alert">{t.outFail}</p>
      <button type="button" onClick={() => { setState('loading'); void boot(); }}>{t.retry}</button>
      <button type="button" onClick={() => { clearLogoutPending('portal'); setState('loading'); void boot(); }}>{t.stay}</button></>}
    {state === 'badlink' && <><p role="alert">{t.badlink}</p>
      <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>{emailField}<button type="submit">{t.send}</button></form></>}
    {state === 'signin' && <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>
      <p>{t.signin}</p>{emailField}<button type="submit">{t.send}</button></form>}
    {state === 'sent' && <p role="status">{t.sent}</p>}
    {state === 'ready' && view && <>
      <h1>{t.hello} <bdi>{view.parent_first_name}</bdi></h1>
      <section><h2>{t.kids}</h2>{view.children.length ? <ul>{view.children.map((ch, i) => <li key={i}><bdi>{ch.first_name}</bdi></li>)}</ul> : <p>{t.noKids}</p>}</section>
      <section><h2>{t.lessons}</h2>{view.lessons.length ? <ul>{view.lessons.map((l, i) => <li key={i}><bdi>{when(l.starts_at)}</bdi> · <bdi>{l.child}</bdi>{l.teacher ? <> · {t.with} <bdi>{l.teacher}</bdi></> : null} · <bdi>{l.duration_min}</bdi> {t.min}</li>)}</ul> : <p>{t.noLessons}</p>}</section>
      <section><h2>{t.invoices}</h2>{view.invoices.length ? <ul>{view.invoices.map((i, k) => <li key={k}>{t.from} <bdi>{day(i.period_start)}</bdi> {t.to} <bdi>{day(addDays(i.period_end, -1))}</bdi> · {t.balance} <bdi dir="ltr">{money(i.balance, i.currency)}</bdi>{i.due_date ? <> · {t.due} <bdi>{day(i.due_date)}</bdi></> : null}{i.pay_url && <> · <a href={i.pay_url} target="_blank" rel="noreferrer noopener">{t.pay}</a></>}</li>)}</ul> : <p>{t.noInv}</p>}</section>
      <section><h2>{t.reports}</h2>{view.reports.length ? <ul>{view.reports.map((r, k) => <li key={k}><bdi dir="ltr">{r.month}</bdi> · <bdi>{r.child}</bdi>{r.memorized_from ? <> · {t.memFrom} <bdi>{r.memorized_from}</bdi>{r.memorized_to ? <> {t.memTo} <bdi>{r.memorized_to}</bdi></> : null}</> : null}{r.rating ? <> · {t.rating} <bdi dir="ltr">{r.rating}/5</bdi></> : null}{r.surah_completed ? ` · ${t.surah}` : ''}</li>)}</ul> : <p>{t.noRep}</p>}</section>
      {logoutFailed && <p role="alert">{t.outFail}</p>}
      <button type="button" disabled={logoutBusy} onClick={() => void out()}>{t.out}</button>
    </>}
  </Shell>;
}

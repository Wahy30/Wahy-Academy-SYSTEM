import { useEffect, useState, type FormEvent } from 'react';
import { api, errorText } from '../../../web/api';

type Step = 'password' | 'totp' | 'enroll' | 'reset' | 'forgot';
type Next = { next: 'done' | 'totp' | 'enroll' };

/** شاشة الدخول: كلمة السر ← كود 2FA (أو تفعيله أول مرة للمالك والإدارة). */
export type ResetLink = { u: string; c: string };
/** يقرا لينك الاستعادة (#reset?u=...&c=...) مرة واحدة ويمسحه من العنوان. بيتنده من App قبل أي فحص جلسة (QA-I47/I50). */
export function takeResetLink(): ResetLink | null {
  const h = window.location.hash;
  if (!h.startsWith('#reset')) return null;
  const q = new URLSearchParams(h.slice(h.indexOf('?') + 1));
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  return { u: q.get('u') ?? '', c: (q.get('c') ?? '').toUpperCase() };
}
export function Login({ onDone, resetLink, onLeave }: { onDone: () => void; resetLink?: ResetLink | null; onLeave?: () => void }) {
  const [step, setStep] = useState<Step>(resetLink ? 'reset' : 'password');
  const [username, setUsername] = useState(resetLink?.u ?? '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [enroll, setEnroll] = useState<{ secret: string; uri: string } | null>(null);
  const [resetCode, setResetCode] = useState(resetLink?.c ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotSendIssue, setForgotSendIssue] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  // عدّاد إعادة الإرسال: 10 دقايق مطابق لكول داون السيرفر (RESET_REQUEST_COOLDOWN_MS) — السيرفر بيرد محايد لو اتطلب قبلها (رِلي المنسق 3:06:12 م)
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setInterval(() => setResendIn((s) => (s > 1 ? s - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [resendIn > 0]);

  // طلب كود الاستعادة (أول مرة أو إعادة إرسال): «=== false» مش «!» — لو الـ API قديم (مفيهوش الحقل) نرجع للسلوك المحايد بدل تنبيه غلط على كل إيميل
  async function requestReset(email: string): Promise<boolean> {
    const r = await api<{ ok: boolean; registered?: boolean; send_issue?: boolean }>('POST', '/auth/password-reset/request', { email });
    if (r.registered === false) { setError('الإيميل ده مش مسجل عندنا في قاعدة البيانات. اتأكد من الإيميل أو كلم الإدارة.'); return false; }
    setForgotSendIssue(r.send_issue === true); // آخر إرسال فشل ← متوعدش بالوصول
    setResendIn(600);
    return true;
  }

  const go = (r: Next) => {
    setCode('');
    if (r.next === 'done') return onDone();
    setStep(r.next);
    if (r.next === 'enroll') void api<{ secret: string; uri: string }>('POST', '/auth/2fa/enroll').then(setEnroll, (e) => setError(errorText(e)));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (step === 'reset' && done) { setDone(false); setStep('password'); onLeave?.(); return; }
      if (step === 'password') {
        const r = await api<Next>('POST', '/auth/login', { username, password });
        setPassword('');
        go(r);
      } else if (step === 'forgot') {
        if (!(await requestReset(forgotEmail.trim()))) return; // إيميل مش مسجل ← تنبيه صريح بدل الرد المحايد
        setForgotSent(true); setDone(false); setStep('reset');
      } else if (step === 'reset') {
        await api('POST', '/auth/password-reset/redeem', { username, code: resetCode, password: newPassword, ...(code ? { totp: code } : {}) });
        setNewPassword('');
        setResetCode('');
        setDone(true); // اتغيرت — ارجع للدخول
      } else if (step === 'totp') go(await api<Next>('POST', '/auth/2fa/verify', { code }));
      else go(await api<Next>('POST', '/auth/2fa/enroll/confirm', { code }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form noValidate className="card login-card" onSubmit={submit}>
        <img src="/logo-96.png" alt="أكاديمية وحي" className="logo" width="96" height="94" />
        <h1>سيستم وحي</h1>
        {step === 'password' && (
          <>
            <label>
              اسم المستخدم
              <input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required dir="ltr" />
            </label>
            <label>
              كلمة السر
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required dir="ltr" />
            </label>
          </>
        )}
        {step === 'enroll' && (
          <div className="enroll">
            <p>
              <strong>التحقق بخطوتين إجباري لحسابك.</strong> افتح تطبيق Google Authenticator (أو أي تطبيق TOTP)، واختار «إدخال مفتاح يدوي»، وحط المفتاح ده:
            </p>
            {enroll ? (
              <>
                <code className="secret" dir="ltr">{enroll.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
                <a href={enroll.uri} dir="ltr">فتح في تطبيق التحقق (من الموبايل)</a>
                <p className="hint">المفتاح بيظهر مرة واحدة بس. متبعتهوش لحد.</p>
              </>
            ) : (
              <p>جاري التجهيز…</p>
            )}
          </div>
        )}
        {step === 'forgot' && (
          <label>
            الإيميل المسجل على حسابك
            <input type="email" autoComplete="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} required dir="ltr" />
          </label>
        )}
        {step === 'reset' && !done && (
          <>
            <p className="note">{forgotSent ? (forgotSendIssue ? 'سجلنا طلبك، بس إرسال الإيميل فيه مشكلة عندنا دلوقتي. لو الكود ماوصلكش، كلم الإدارة.' : 'سجلنا طلبك. كود الاستعادة صالح 30 دقيقة من وقت إرساله. لو ماوصلكش على إيميلك خلال دقايق، جرّب تاني أو كلم الإدارة.') : 'كود الاستعادة بيتبعت على إيميلك وصالح 30 دقيقة. لو اللينك جابك هنا، اسم المستخدم والكود متعبّيين لوحدهم.'}</p>
            <label>
              اسم المستخدم
              <input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required dir="ltr" />
            </label>
            <label>
              كود الاستعادة
              <input autoComplete="off" value={resetCode} onChange={(e) => setResetCode(e.target.value.trim().toUpperCase())} required dir="ltr" />
            </label>
            <label>
              كلمة السر الجديدة (10 حروف على الأقل)
              <input type="password" autoComplete="new-password" minLength={10} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required dir="ltr" />
            </label>
            <label>
              كود التحقق بخطوتين (لو مفعّل على حسابك)
              <input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} dir="ltr" />
            </label>
          </>
        )}
        {step === 'reset' && done && <p className="note">اتغيرت كلمة السر واتقفلت كل الجلسات القديمة. سجّل دخولك بالجديدة.</p>}
        {(step === 'totp' || step === 'enroll') && (
          <label>
            الكود من تطبيق التحقق (6 أرقام)
            <input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required dir="ltr" />
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy || (step === 'forgot' && forgotSent)}>
          {step === 'password' ? 'دخول' : step === 'reset' && done ? 'رجوع للدخول' : step === 'forgot' ? 'ابعتلي كود استعادة' : 'تأكيد'}
        </button>
        {step === 'password' && (
          <>
            <button type="button" className="invoice-secondary" onClick={() => { setError(null); setForgotSent(false); setStep('forgot'); }}>
              نسيت كلمة السر؟
            </button>
            <button type="button" className="invoice-secondary" onClick={() => { setError(null); setDone(false); setStep('reset'); }}>
              عندي كود استعادة كلمة سر
            </button>
          </>
        )}
        {step === 'reset' && !done && forgotSent && (
          <button type="button" className="invoice-secondary" disabled={busy || resendIn > 0}
            onClick={() => { setError(null); setBusy(true); void requestReset(forgotEmail.trim()).catch((e2) => setError(errorText(e2))).finally(() => setBusy(false)); }}>
            {resendIn > 0 ? `ابعت الكود تاني بعد ${Math.floor(resendIn / 60)}:${String(resendIn % 60).padStart(2, '0')}` : 'ابعت الكود تاني'}
          </button>
        )}
        {(step === 'reset' && !done || step === 'forgot') && (
          <button type="button" className="invoice-secondary" onClick={() => { setError(null); setStep('password'); }}>
            رجوع للدخول
          </button>
        )}
      </form>
    </div>
  );
}

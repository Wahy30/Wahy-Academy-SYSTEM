import { useEffect, useRef, useState, type FormEvent } from 'react';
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
    if (r.registered === false) { setError('الإيميل ده مش مسجل عندنا. اتأكد من الإيميل أو كلّم الإدارة.'); return false; }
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
              <PasswordField id="login-password" autoComplete="current-password" value={password} onChange={setPassword} required />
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
              <p>جارٍ التجهيز…</p>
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
              <PasswordField id="login-new-password" autoComplete="new-password" minLength={10} value={newPassword} onChange={setNewPassword} required />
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
            <button type="button" className="link" onClick={() => { setError(null); setForgotSent(false); setStep('forgot'); }}>
              نسيت كلمة السر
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

/**
 * حقل كلمة سر بزرار عين جوه الحقل (طلب المالك ٨ ديسمبر ٢٠٢٦): «حقل واحد، مفيش أي طريقة يشوف اللي كتبه.
 * أول شاشة في السيستم، وأكتر حاجة بتتكتب غلط، والموظف على موبايله».
 *
 * محلي في شاشة الدخول عن قصد: القاعدة بتقول الكومبوننت المشترك مش بيتعمل في الشاشة، وترقيته لطبقة
 * الفورم قرار المالك. لما يتقرر، الجسم ده بيتنقل زي ما هو وبيستخدمه الـ١١ حقل كلمة سر التانيين.
 *
 * aria-label ثابت بالعربي + aria-pressed: الزرار بيشتغل ويطفي (مش تاب ومش لينك)، فالقارئ الصوتي
 * بيقول «إظهار كلمة السر، مضغوط» = النص ظاهر. تغيير الاسم مع الحالة بيخلط القارئ الصوتي.
 */
function PasswordField({ id, value, onChange, autoComplete, required, minLength }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password' | 'off';
  required?: boolean;
  minLength?: number;
}) {
  const [shown, setShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <span className="login-password">
      <input ref={input} id={id} type={shown ? 'text' : 'password'} autoComplete={autoComplete} value={value}
        onChange={(e) => onChange(e.target.value)} required={required} minLength={minLength} dir="ltr" />
      <button type="button" className="login-password-reveal" aria-label="إظهار كلمة السر" aria-pressed={shown}
        onClick={() => { setShown((v) => !v); input.current?.focus(); }}>
        <EyeIcon crossed={shown} />
      </button>
    </span>
  );
}

/** أيقونة العين: مفتوحة = النص مخفي وده اللي هيعمله الضغط، مشطوبة = النص ظاهر. */
function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {crossed
        ? <><path d="M3 3l18 18" /><path d="M10.6 6.2A9.9 9.9 0 0 1 12 6c6.4 0 10 6 10 6a17.6 17.6 0 0 1-3.4 3.9" /><path d="M6.3 7.5A17.4 17.4 0 0 0 2 12s3.6 6 10 6a9.9 9.9 0 0 0 4-.8" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>
        : <><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" /><circle cx="12" cy="12" r="3" /></>}
    </svg>
  );
}

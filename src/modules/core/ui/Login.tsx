import { useEffect, useState, type FormEvent } from 'react';
import { api, errorText } from '../../../web/api';
import { PasswordField, TextField } from '../../../web/form';
import { ActionButton, LinkButton, LoadingState, Panel } from '../../../web/ui';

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
      <Panel as="form" variant="card" className="login-card" noValidate onSubmit={submit}>
        <img src="/logo-96.png" alt="أكاديمية وحي" className="logo" width="96" height="94" />
        <h1>سيستم وحي</h1>
        {step === 'password' && (
          <>
            <TextField label="اسم المستخدم" autoComplete="username" value={username} onChange={setUsername} required dir="ltr" />
            <PasswordField layout="inline" label="كلمة السر" id="login-password" autoComplete="current-password" value={password} onChange={setPassword} required dir="ltr" />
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
              <LoadingState variant="text" label="جارٍ التجهيز…" />
            )}
          </div>
        )}
        {step === 'forgot' && (
          <TextField label="الإيميل المسجل على حسابك" type="email" autoComplete="email" value={forgotEmail} onChange={setForgotEmail} required dir="ltr" />
        )}
        {step === 'reset' && !done && (
          <>
            <p className="note">{forgotSent ? (forgotSendIssue ? 'سجلنا طلبك، بس إرسال الإيميل فيه مشكلة عندنا دلوقتي. لو الكود ماوصلكش، كلم الإدارة.' : 'سجلنا طلبك. كود الاستعادة صالح 30 دقيقة من وقت إرساله. لو ماوصلكش على إيميلك خلال دقايق، جرّب تاني أو كلم الإدارة.') : 'كود الاستعادة بيتبعت على إيميلك وصالح 30 دقيقة. لو اللينك جابك هنا، اسم المستخدم والكود متعبّيين لوحدهم.'}</p>
            <TextField label="اسم المستخدم" autoComplete="username" value={username} onChange={setUsername} required dir="ltr" />
            <TextField label="كود الاستعادة" autoComplete="off" value={resetCode} onChange={(v) => setResetCode(v.trim().toUpperCase())} required dir="ltr" />
            <PasswordField layout="inline" label="كلمة السر الجديدة (10 حروف على الأقل)" id="login-new-password" autoComplete="new-password" minLength={10} value={newPassword} onChange={setNewPassword} required dir="ltr" />
            <TextField label="كود التحقق بخطوتين (لو مفعّل على حسابك)" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))} dir="ltr" />
          </>
        )}
        {step === 'reset' && done && <p className="note">اتغيرت كلمة السر واتقفلت كل الجلسات القديمة. سجّل دخولك بالجديدة.</p>}
        {(step === 'totp' || step === 'enroll') && (
          <TextField label="الكود من تطبيق التحقق (6 أرقام)" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))} required dir="ltr" />
        )}
        {error && <p className="error">{error}</p>}
        <ActionButton type="submit" shape="legacy" disabled={busy || (step === 'forgot' && forgotSent)} label={
          step === 'password' ? 'دخول' : step === 'reset' && done ? 'رجوع للدخول' : step === 'forgot' ? 'ابعتلي كود استعادة' : 'تأكيد'
        } />
        {step === 'password' && (
          <>
            <LinkButton type="button" onClick={() => { setError(null); setForgotSent(false); setStep('forgot'); }}>
              نسيت كلمة السر
            </LinkButton>
            <ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>
              عندي كود استعادة كلمة سر
            </>} onClick={() => { setError(null); setDone(false); setStep('reset'); }} />
          </>
        )}
        {step === 'reset' && !done && forgotSent && (
          <ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" action={{ visible: true, allowed: !(busy || resendIn > 0) }} label={<>
            {resendIn > 0 ? `ابعت الكود تاني بعد ${Math.floor(resendIn / 60)}:${String(resendIn % 60).padStart(2, '0')}` : 'ابعت الكود تاني'}
          </>} onClick={() => { setError(null); setBusy(true); void requestReset(forgotEmail.trim()).catch((e2) => setError(errorText(e2))).finally(() => setBusy(false)); }} />
        )}
        {(step === 'reset' && !done || step === 'forgot') && (
          <ActionButton shape="legacy" reasonVisible={false} className="invoice-secondary" label={<>
            رجوع للدخول
          </>} onClick={() => { setError(null); setStep('password'); }} />
        )}
      </Panel>
    </div>
  );
}

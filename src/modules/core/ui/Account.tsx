import { Panel } from '../../../web/ui/Panel';
import { useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions';
import { TextField } from '../../../web/form';
import { PageHeader } from '../../../web/ui/components';

/** حسابي: تغيير كلمة السر + تفعيل 2FA (اختياري لغير المالك والإدارة). */
export function Account({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [pw, setPw] = useState({ current: '', next: '' });
  const [enroll, setEnroll] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      return true;
    } catch (e) {
      setMsg(errorText(e));
      return false;
    }
  };

  // B8-17: أول شرط ناقص بس — الزرار معطّل بس بسبب مقروء.
  const pwReason = !pw.current && !pw.next ? 'اكتب كلمة السر الحالية والجديدة.'
    : pw.next.length < 10 ? 'اكتب كلمة السر الجديدة، 10 حروف على الأقل.'
    : !pw.current ? 'اكتب كلمة السر الحالية.'
    : null;

  async function changePw() {
    if (await run(() => api('POST', '/auth/password', pw), 'اتغيرت كلمة السر، واتقفلت جلساتك التانية.')) setPw({ current: '', next: '' });
  }
  async function confirm() {
    if (await run(() => api('POST', '/auth/2fa/enroll/confirm', { code }), 'اتفعل التحقق بخطوتين.')) {
      setEnroll(null);
      onChanged();
    }
  }

  return (
    <section>
      <PageHeader/>
      {msg && <p className="note">{msg}</p>}
      {/* proposed by engineer, ChatGPT and Gemini; owners have NOT seen it */}
      <Panel as="form" noValidate className="inline-form" onSubmit={(e) => { e.preventDefault(); void changePw(); }}>
        <h3>تغيير كلمة السر</h3>
        <TextField label="الحالية" labelHidden ariaLabel="الحالية" type="password" placeholder="الحالية" dir="ltr" autoComplete="current-password" value={pw.current} onChange={(v) => setPw({ ...pw, current: v })} required />
        <TextField label="الجديدة (10 حروف على الأقل)" labelHidden ariaLabel="الجديدة (10 حروف على الأقل)" type="password" placeholder="الجديدة (10 حروف على الأقل)" dir="ltr" autoComplete="new-password" value={pw.next} onChange={(v) => setPw({ ...pw, next: v })} required />
        <ActionButton tone="primary" label="حفظ" action={{ visible: true, allowed: !pwReason, reason: pwReason ?? undefined }} onClick={() => void changePw()} />
      </Panel>
      <Panel as="div" >
        <h3>التحقق بخطوتين</h3>
        {me.user.totp_enabled ? (
          <p>مفعّل. لو الموبايل ضاع، المالك يقدر يلغيه من شاشة المستخدمين.</p>
        ) : enroll ? (
          <form noValidate className="inline-form" onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
            <p>حط المفتاح ده في تطبيق المصادقة (إدخال يدوي):</p>
            <code className="secret" dir="ltr">{enroll.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
            {/* proposed by engineer, ChatGPT and Gemini; owners have NOT seen it */}
            <TextField label="الكود" labelHidden ariaLabel="الكود" inputMode="numeric" pattern="\d{6}" maxLength={6} placeholder="الكود" dir="ltr" value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))} required />
            <ActionButton tone="primary" label="تأكيد" action={LOCAL_ACTION} onClick={() => void confirm()} />
          </form>
        ) : (
          <><p>الحالة: مش مفعّل</p><ActionButton label="تفعيل التحقق بخطوتين" action={LOCAL_ACTION} onClick={() => void run(async () => setEnroll(await api('POST', '/auth/2fa/enroll')), '')} /></>
        )}
      </Panel>
    </section>
  );
}

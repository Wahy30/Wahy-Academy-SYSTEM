// ربط respond.io من شاشة الإعدادات (قاعدة v2.3): للمالك بس، القيم write-only ومشفرة في D1، والاختبار job بعد الطلب.
import { Panel } from '../../../web/ui/Panel';
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useState, type FormEvent } from 'react';
import { api } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { ErrorState, LoadingState, StatusBadge } from '../../../web/ui/components';
import { formatInstant } from '../../../web/format';
import { useAct } from './shared';
import '../../meta/ui/metaConnection.css';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';
import { TextField } from '../../../web/form/TextField';
import { LinkButton } from '../../../web/ui/actions';

interface View {
  configured: boolean; key_available: boolean; has_api_token: boolean; has_webhook_key: boolean; channel_id: number | null; business_number: string | null;
  test_status: 'not_tested' | 'testing' | 'connected' | 'failed'; test_error: string | null; tested_at: string | null;
  last_webhook_at: string | null; last_webhook_rejected_at: string | null; sending_enabled: boolean; lifecycle_sync: boolean; webhook_path: string;
}
const path = '/conversations/connection';
const TEST: Record<View['test_status'], string> = { not_tested: 'لسه ما اتختبرش', testing: 'جارٍ الاختبار', connected: 'الاتصال شغال', failed: 'الاتصال فشل. راجع بيانات الربط وجرّب تاني.' };
const ERR: Record<string, string> = { unauthorized: 'الخدمة رفضت مفتاح الوصول. ادخل مفتاح صحيح من حساب الخدمة وجرّب تاني.', channel_not_found: 'رقم القناة مش موجود في الحساب. راجع الرقم وجرّب تاني.', network: 'فيه مشكلة في الاتصال. جرّب تاني بعد شوية.', rate_limited: 'respond.io طالب نستنى', not_configured: 'مفيش مفتاح وصول محفوظ', invalid_response: 'رد مش مفهوم من respond.io' };

export function RespondioConnection() {
  const { resource, reload } = useResource<View>('respondio-connection', s => api('GET', path, undefined, s));
  const { act, busy, Feedback } = useAct(reload);
  // مفتاح الوصول ومفتاح التوقيع في state مش ref: القيمة في الـDOM في الحالتين، والفرق إن الفورم بقت معروفة القيمة قبل الحفظ.
  const [apiToken, setApiToken] = useState(''), [hookKey, setHookKey] = useState('');
  const [confirm, setConfirm] = useState(false);
  const d = resource.status === 'ready' ? resource.data : null;
  const [channel, setChannel] = useState<string | null>(null), [number, setNumber] = useState<string | null>(null);
  function save(e: FormEvent) {
    e.preventDefault(); if (!d || busy) return;
    const body: Record<string, unknown> = {};
    const t = apiToken.trim(), h = hookKey.trim();
    if (t) body.api_token = t;
    if (h) body.webhook_key = h;
    const ch = (channel ?? (d.channel_id ? String(d.channel_id) : '')).trim();
    body.channel_id = ch === '' ? null : Number(ch);
    body.business_number = (number ?? d.business_number ?? '').trim() || null;
    setApiToken(''); setHookKey('');
    void act('POST', path, body, 'اتحفظ الربط. اختبر الاتصال.');
  }
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return <Panel className="meta-connection" dir="rtl" aria-labelledby="respondio-title">
    <header className="meta-connection-header"><div><h3 id="respondio-title">ربط respond.io</h3><p className="hint">الرسايل الداخلة بتعمل بطاقات تلقائي، والإرسال بيحترم قواعد التواصل وعدم التواصل.</p></div>{d && <StatusBadge tone={d.configured ? 'success' : 'neutral'}>{d.configured ? 'محفوظ' : 'مش مربوط'}</StatusBadge>}</header>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {d && <>
      {!d.key_available && <p role="alert" className="error">مفتاح التشفير مش متظبط على السيستم لسه (بيتحط مرة واحدة وقت النشر). الحفظ مقفول لحد وقتها.</p>}
      <dl className="meta-connection-status">
        <div><dt>اختبار الاتصال</dt><dd>{TEST[d.test_status]}{d.test_error && ` · ${ERR[d.test_error] ?? 'مشكلة مش معروفة'}`}{d.tested_at && ` (${formatInstant(d.tested_at)})`}</dd></div>
        <div><dt>آخر رسالة وصلت</dt><dd>{d.last_webhook_at ? formatInstant(d.last_webhook_at) : 'لسه مفيش'}</dd></div>
        <div><dt>آخر طلب اترفض (توقيع غلط)</dt><dd>{d.last_webhook_rejected_at ? formatInstant(d.last_webhook_rejected_at) : 'مفيش'}</dd></div>
        <div><dt>رابط الإشعارات التلقائية</dt><dd><bdi dir="ltr">{origin + d.webhook_path}</bdi></dd></div>
      </dl>
      <p className="hint">{d.has_api_token ? 'مفتاح الوصول محفوظ ومبيظهرش تاني. سيب الخانة فاضية عشان تحتفظ بالقديم.' : 'مفيش مفتاح وصول محفوظ لسه. الصق توكن respond.io عشان تربط.'} {d.has_webhook_key ? 'مفتاح التوقيع محفوظ.' : 'من غير مفتاح التوقيع كل الرسايل الداخلة بتترفض.'}</p>
      <form noValidate className="meta-connection-form" onSubmit={save} autoComplete="off">
        <TextField label="مفتاح الوصول من respond.io" dir="ltr" type="password" autoComplete="new-password" minLength={8} maxLength={4096} disabled={busy || !d.key_available} required={!d.has_api_token} value={apiToken} onChange={setApiToken} />
        <TextField label="مفتاح توقيع الإشعارات التلقائية" dir="ltr" type="password" autoComplete="new-password" minLength={8} maxLength={4096} disabled={busy || !d.key_available} value={hookKey} onChange={setHookKey} />
        <TextField label="معرّف القناة" dir="ltr" inputMode="numeric" pattern="[0-9]{0,15}" value={channel ?? (d.channel_id ? String(d.channel_id) : '')} disabled={busy} onChange={setChannel} />
        <TextField label="رقم الواتساب بتاعنا بالصيغة الدولية" dir="ltr" placeholder="+20…" value={number ?? d.business_number ?? ''} disabled={busy} onChange={setNumber} />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !d.key_available) }} type="submit" label={<>{d.configured ? 'حفظ التعديل' : 'حفظ الربط'}</>} />
      </form>
      <div className="meta-connection-actions">
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !d.configured || d.test_status === 'testing') }} onClick={() => void act('POST', path + '/test', {}, 'اتطلب الاختبار. حدّث الحالة بعد دقيقة.')} label={<>اختبار الاتصال</>} />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !d.configured) }} onClick={() => void act('POST', path, { sending_enabled: !d.sending_enabled }, d.sending_enabled ? 'اتقفل الإرسال.' : 'اتفعّل الإرسال.')} label={<>{d.sending_enabled ? 'إيقاف الإرسال' : 'تفعيل الإرسال'}</>} />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !d.configured) }} onClick={() => void act('POST', path, { lifecycle_sync: !d.lifecycle_sync }, 'اتحفظ.')} label={<>{d.lifecycle_sync ? 'إيقاف مزامنة المراحل' : 'تفعيل مزامنة المراحل'}</>} />
        <RefreshButton onClick={reload} target="الحالة" />
        {d.configured && <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="meta-disconnect" onClick={() => setConfirm(true)} label={<>فصل الربط</>} />}
      </div>
      {confirm && <div className="meta-confirm"><p>هيتحذف مفتاح الوصول ومفتاح التوقيع ويتقفل الإرسال. الرسايل القديمة بتفضل محفوظة. ألغِ مفتاح الوصول من respond.io كمان.</p>
        <div className="meta-connection-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="meta-disconnect" onClick={() => { setConfirm(false); void act('DELETE', path, {}, 'اتفصل الربط.'); }} label={<>تأكيد الفصل</>} /><LinkButton type="button" onClick={() => setConfirm(false)}>إلغاء</LinkButton></div></div>}
      <p className="hint">الإشعارات التلقائية محتاجة باقة respond.io اللي فيها Webhooks. حط الرابط اللي فوق في respond.io واختار أحداث الرسايل الجديدة.</p>
    </>}
    <Feedback />
  </Panel>;
}

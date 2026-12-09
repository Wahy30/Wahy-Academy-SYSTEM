// المرحلة 4: ربط Gmail للإرسال (OAuth بصلاحية الإرسال بس) من الإعدادات — للمالك. نفس طريقة ربط Google Drive.
import { Panel, ErrorState, LoadingState, ActionButton, DetailList, DetailItem } from '../../../web/ui';
import '../../../shared/ui/config.css'; // عناصر الإعدادات المشتركة (G): من غير اعتماد على ستايل الفواتير
import { useEffect, useRef, useState } from 'react';
import { api, errorText } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { formatInstant } from '../../../web/format';
import { TextField } from '../../../web/form/TextField';
import { TextArea } from '../../../web/form/TextArea';

const TEST: Record<string, string> = { testing: 'جارٍ الاختبار', connected: 'الاتصال شغال', failed: 'الاتصال بجيميل فشل. راجع بيانات الربط وجرّب تاني.' };
type Status = { key_available: boolean; client_saved: boolean; client_id: string | null; from_address: string | null; from_name: string | null; linked: boolean; linking: boolean; error: string | null; linked_at: string | null; test_status: string; test_error: string | null; emails: Record<string, number>; allowlist_extra?: string[] };
const RETURN_FLAG = 'wahy.gmailLink';
/** جوجل رجّع المتصفح هنا بعد صفحة الموافقة على Gmail (مش Drive — كل ربط ليه علامته). */
export function isGmailReturn(): boolean {
  try { const q = new URLSearchParams(window.location.search); return !!q.get('state') && (!!q.get('code') || !!q.get('error')) && sessionStorage.getItem(RETURN_FLAG) === '1'; } catch { return false; }
}

export function GmailConnection() {
  const { resource, reload } = useResource('gmail-connection', (s) => api<Status>('GET', '/email/connection', undefined, s));
  const [clientId, setClientId] = useState(''), [secret, setSecret] = useState(''), [from, setFrom] = useState(''), [name, setName] = useState('');
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null), [edit, setEdit] = useState(false);
  // قايمة سماح مستلمي staging (7 ديسمبر): أي تغيير من هنا بيتسجل في سجل المراجعة قبل/بعد.
  const [allow, setAllow] = useState<string | null>(null);
  const d = resource.status === 'ready' ? resource.data : null;
  const redirectUri = window.location.origin + '/';
  const finished = useRef(false);
  useEffect(() => {
    if (finished.current || !isGmailReturn()) return;
    finished.current = true;
    const q = new URLSearchParams(window.location.search), code = q.get('code'), state = q.get('state');
    sessionStorage.removeItem(RETURN_FLAG); window.history.replaceState(null, '', '/');
    if (!code || !state) { setNotice({ ok: false, text: 'الربط اتلغى من صفحة جوجل.' }); return; }
    setBusy(true);
    api('POST', '/email/connection/finish', { code, state }).then(() => { setNotice({ ok: true, text: 'جوجل وافق. بنكمل الربط، ثواني.' }); reload(); }).catch((e) => setNotice({ ok: false, text: errorText(e) })).finally(() => setBusy(false));
  }, [reload]);
  useEffect(() => { if (!d?.linking) return; const t = setTimeout(reload, 3000); return () => clearTimeout(t); }, [d, reload]);
  const act = async (fn: () => Promise<void>) => { setBusy(true); setNotice(null); try { await fn(); reload(); } catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); } };
  const saveClient = () => act(async () => {
    const body: Record<string, unknown> = { from_address: (from || d?.from_address || '').trim(), from_name: name.trim() || d?.from_name || undefined };
    if (clientId.trim()) body.client_id = clientId.trim();
    if (secret.trim()) body.client_secret = secret.trim();
    await api('POST', '/email/connection/client', body);
    setSecret(''); setEdit(false); setNotice({ ok: true, text: 'اتحفظ. اضغط «اربط Gmail» ووافق من حساب الأكاديمية.' });
  });
  const allowValue = allow ?? (d?.allowlist_extra ?? []).join('\n');
  const saveAllow = () => act(async () => {
    const list = allowValue.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
    await api('POST', '/email/allowlist-extra', { addresses: list });
    setAllow(null); setNotice({ ok: true, text: 'قايمة السماح اتحفظت.' });
  });
  const start = () => act(async () => { const r = await api<{ url: string }>('POST', '/email/connection/start', { redirect_uri: redirectUri }); sessionStorage.setItem(RETURN_FLAG, '1'); window.location.assign(r.url); });
  const copy = (v: string) => { void navigator.clipboard?.writeText(v); setNotice({ ok: true, text: 'اتنسخ.' }); };
  return <Panel variant="config-card" aria-labelledby="gmail-h" data-form-density="compact">
    <h3 id="gmail-h">الإيميل (Gmail)</h3>
    <p className="hint">الإيميلات بتتبعت من حساب Gmail بتاع الأكاديمية (مجاني). السيستم بياخد صلاحية «إرسال» بس، ومبيقراش أي إيميل.</p>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {d && <DetailList variant="pairs" baseClassName="">
      <DetailItem label="الحالة">{d.linked ? `مربوط${d.linked_at ? ' من ' + formatInstant(d.linked_at) : ''} · بيبعت من ${d.from_address}` : d.linking ? 'بنكمل الربط…' : 'مش مربوط'}</DetailItem>
      <DetailItem label="الإيميلات">{Object.entries(d.emails ?? {}).map(([k, v]) => `${k}: ${v}`).join(' · ') || 'لسه مفيش'}</DetailItem>
      {d.test_status !== 'not_tested' && <DetailItem label="آخر اختبار">{TEST[d.test_status] ?? 'مش معروف'}{d.test_error ? ' · مشكلة مش معروفة' : ''}</DetailItem>}
    </DetailList>}
    {d?.error && <p role="alert" className="config-callout">{d.error}</p>}
    {d && <Panel as="fieldset" variant="config-card" >
      <legend>قايمة السماح (ستيدج)</legend>
      <p className="hint">على الستيدج السيستم بيبعت إيميل حقيقي للعناوين دي بس (والتلاتة الأساسية دايمًا مسموحة). أي عنوان تاني بيتمنع. عنوان في كل سطر.</p>
      <TextArea ariaLabel="عناوين مسموحة على الستيدج" dir="ltr" rows={6} value={allowValue} onChange={setAllow} />
      <ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(busy) }} label={<>احفظ القايمة</>} onClick={saveAllow} />
    </Panel>}
    {d && (!d.client_saved || edit) && <div className="drive-link">
      <ol className="drive-steps">
        <li>في <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">Google Cloud</a> بحساب الأكاديمية (ممكن نفس مشروع النسخ الاحتياطي)، فعّل <a href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noreferrer">Gmail API</a>.</li>
        <li>في شاشة الموافقة (OAuth consent) اعمل Publish app عشان الربط ميقفش بعد 7 أيام.</li>
        <li>اعمل OAuth client من نوع Web application، وفي Authorized redirect URIs حط:
          <div className="drive-copy"><code dir="ltr">{redirectUri}</code><ActionButton shape="legacy" reasonVisible={false} className="config-secondary" label={<>انسخ</>} onClick={() => copy(redirectUri)} /></div></li>
      </ol>
      <div className="drive-fields">
        <TextField label="معرّف التطبيق" dir="ltr" placeholder={d.client_id ?? '1234-abc.apps.googleusercontent.com'} value={clientId} onChange={setClientId} autoComplete="off" />
        <TextField label="المفتاح السري للتطبيق" dir="ltr" type="password" value={secret} onChange={setSecret} autoComplete="off" />
        <TextField label="إيميل الإرسال (نفس حساب Gmail)" dir="ltr" placeholder={d.from_address ?? 'admin@wahyacademy.online'} value={from} onChange={setFrom} />
        <TextField label="اسم المرسل" placeholder={d.from_name ?? 'Wahy Academy'} value={name} onChange={setName} maxLength={60} />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={() => void saveClient()} label={<>احفظ</>} />
        {edit && <ActionButton shape="legacy" reasonVisible={false} className="config-secondary" label={<>إلغاء</>} onClick={() => setEdit(false)} />}
      </div>
    </div>}
    {d?.client_saved && !edit && <div className="drive-actions">
      {!d.linked && <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || d.linking) }} onClick={() => void start()} label={<>اربط Gmail</>} />}
      {d.linked && <ActionButton shape="legacy" reasonVisible={false} className="config-secondary" action={{ visible: true, allowed: !(busy) }} label={<>ابعت إيميل تجربة</>} onClick={() => void act(async () => { await api('POST', '/email/connection/test', {}); setNotice({ ok: true, text: 'بعتنا إيميل تجربة لعنوان الإرسال.' }); })} />}
      {d.linked && <ActionButton shape="legacy" reasonVisible={false} className="config-secondary" action={{ visible: true, allowed: !(busy) }} label={<>فك الربط</>} onClick={() => void act(async () => { await api('DELETE', '/email/connection'); setNotice({ ok: true, text: 'اتفك الربط.' }); })} />}
      <ActionButton shape="legacy" reasonVisible={false} className="config-secondary" action={{ visible: true, allowed: !(busy) }} label={<>غيّر البيانات</>} onClick={() => setEdit(true)} />
    </div>}
    {notice && <p role={notice.ok ? 'status' : 'alert'} className="config-callout">{notice.text}</p>}
  </Panel>;
}

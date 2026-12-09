// المرحلة 4: روابط الدفع على كارت الأسرة (نفس صلاحية «تسجيل دفعة»). الرابط بيتعمل بعد الطلب، فالشاشة بتتحدث لوحدها.
import { LoadingState, Panel, ActionButton, LOCAL_ACTION } from '../../../web/ui';
import { useEffect, useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { formatInstant } from '../../../web/format';
import { FormNotices, TextField } from '../../../web/form';

type Link = { id: string; invoice_id: string; amount: number; currency: string; status: string; url: string | null; error: string | null; expires_at: string; paid_at: string | null; created_at: string };
type View = { enabled: boolean; links: Link[]; invoices: { id: string; due_date: string | null; period_start: string | null; balance: number }[] };
const ERR: Record<string, string> = { not_found_at_provider: 'الرابط مش موجود عند مزود الدفع', closed_manually: 'اتقفل يدويًا من الإدارة، ولازم يتأكد من PayPal إنه مش شغال', cancel_unconfirmed: 'الإلغاء ما اتأكدش من PayPal فاتقفل بعد مهلة، ولازم يتأكد من PayPal إنه مش شغال' };
const STATUS: Record<string, string> = { creating: 'بيتعمل…', open: 'مفتوح', paid: 'اتدفع (مستني تأكيد الإدارة)', cancelling: 'بيتلغي…', cancelled: 'اتلغى', expired: 'خلص وقته', failed: 'فشل', external: 'محتاج مراجعة' };
const usd = (minor: number) => '$' + (minor / 100).toFixed(2);

export function FamilyPayLinks({ me, familyId }: { me: Me; familyId: string }) {
  // قرار ٩ ديسمبر ٢٠٢٦: المحاسب بيشوف القسم للقراءة والإنهاء اليدوي بس — مفيش إنشاء رابط ولا إلغاء ولا إعادة محاولة.
  const accountant = me.user.role === 'accountant';
  const allowed = me.permissions.includes('billing.recordPayment') && (['owner', 'admin', 'sales'].includes(me.user.role) || accountant);
  const { resource, reload } = useResource(allowed ? 'paylinks:' + familyId : null, (s) => api<View>('GET', '/paylinks/families/' + familyId, undefined, s));
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<string | null>(null), [closing, setClosing] = useState<string | null>(null), [why, setWhy] = useState('');
  // قرار ٩ ديسمبر ٢٠٢٦: الإنهاء اليدوي صلاحية صريحة (billing.paylinkForceClose) — مالك/أدمن/محاسب، مش كل من بيسجّل دفعة.
  const canForceClose = me.permissions.includes('billing.paylinkForceClose');
  const canManageLinks = !accountant;
  const d = resource.status === 'ready' ? resource.data : null;
  const pending = !!d?.links?.some((l) => l.status === 'creating' || l.status === 'cancelling');
  useEffect(() => { if (!pending) return; const t = setTimeout(reload, 3000); return () => clearTimeout(t); }, [pending, reload, d]);
  // QA: القسم كان بيرجع null وهو بيتحمّل أو لما الطلب يفشل، فكان بيختفي من الكارت من غير أي أثر.
  if (!allowed) return null;
  if (resource.status === 'error') return <Panel variant={['card', 'billing']} role="alert"><h3>روابط الدفع</h3><p>مش قادرين نجيب روابط الدفع دلوقتي: {resource.message}</p><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>حاول تاني</>} onClick={reload} /></Panel>;
  if (!d) return <Panel variant={['card', 'billing']} aria-busy="true"><h3>روابط الدفع</h3><LoadingState variant="text" className="hint" label="بيتحمّل…" /></Panel>;
  if (!Array.isArray(d.links)) return <Panel variant={['card', 'billing']} role="alert"><h3>روابط الدفع</h3><p>الرد وصل بشكل مش متوقع، فمش بنعرض بيانات ناقصة.</p><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>حاول تاني</>} onClick={reload} /></Panel>;
  if (!d.enabled && !d.links.length) return <Panel variant={['card', 'billing']} ><h3>روابط الدفع</h3><p className="hint">ربط PayPal مش متظبط في الإعدادات، فمفيش روابط دفع تتفتح.</p></Panel>;
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setNotice(null); try { await fn(); reload(); } catch (e) { setNotice(errorText(e)); } finally { setBusy(false); } };
  const copy = (u: string) => { void navigator.clipboard?.writeText(u); setNotice('الرابط اتنسخ. ابعته لولي الأمر.'); };
  return <Panel variant={['card', 'billing']} aria-labelledby={'paylinks-' + familyId}>
    <h3 id={'paylinks-' + familyId}>روابط الدفع</h3>
    {canManageLinks && d.enabled && (d.invoices ?? []).length > 0 && <ul className="plain-list">{d.invoices.map((i) => <li key={i.id}>فاتورة {i.period_start ?? ''} · متبقي {usd(i.balance)} <ActionButton shape="legacy" reasonVisible={false} label="اعمل رابط دفع" action={{ visible: true, allowed: !(busy) }} onClick={() => void act(() => api('POST', '/paylinks', { invoice_id: i.id }))} /></li>)}</ul>}
    {d.links.length > 0 && <ul className="plain-list">{d.links.map((l) => <li key={l.id}>
      {usd(l.amount)} · {STATUS[l.status] ?? 'مش معروف'}{l.error && l.status !== 'open' ? ` (${ERR[l.error] ?? 'حصلت مشكلة في الرابط'})` : ''} · {formatInstant(l.created_at)}
      {l.status === 'open' && l.url && <> <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>انسخ الرابط</>} onClick={() => copy(l.url!)} /> {canManageLinks && <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label="إلغاء" action={{ visible: true, allowed: !(busy) }} onClick={() => void act(() => api('POST', '/paylinks/' + l.id + '/cancel', {}))} />} </>}
      {l.status === 'cancelling' && <> {canManageLinks && <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label="إعادة محاولة الإلغاء" action={{ visible: true, allowed: !(busy) }} onClick={() => void act(() => api('POST', '/paylinks/' + l.id + '/cancel', {}))} />}
        {canForceClose && closing !== l.id && <> <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>إنهاء يدوي</>} onClick={() => { setClosing(l.id); setWhy(''); }} /></>}
        {canForceClose && closing === l.id && <form noValidate onSubmit={(e) => { e.preventDefault(); void act(async () => { await api('POST', '/paylinks/' + l.id + '/force-close', { reason: why.trim() }); setClosing(null); }); }}>
          <p className="hint">الإنهاء اليدوي بيفك الفاتورة من الرابط، بس مفيش تأكيد إن PayPal ألغاه. افتح PayPal وتأكد إن الرابط مش شغال قبل ما تكمّل.</p>
          <TextField label="سبب الإنهاء (هيظهر في سجل التغييرات)" value={why} onChange={setWhy} maxLength={300} required />
          <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || why.trim().length < 3) }} type="submit" label={<>اقفل الرابط</>} /> <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>رجوع</>} onClick={() => setClosing(null)} />
        </form>}</>}
    </li>)}</ul>}
    {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: 'status', content: notice }]} />}
  </Panel>;
}

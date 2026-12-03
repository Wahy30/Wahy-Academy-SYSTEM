// المرحلة ٤: رابطات الدفع على كارت الأسرة (نفس صلاحية «تسجيل دفعة»). الرابط بيتعمل بعد الطلب، فالشاشة بتتحدث لوحدها.
import { useEffect, useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { formatInstant } from '../../../web/format';

type Link = { id: string; invoice_id: string; amount: number; currency: string; status: string; url: string | null; error: string | null; expires_at: string; paid_at: string | null; created_at: string };
type View = { enabled: boolean; links: Link[]; invoices: { id: string; due_date: string | null; period_start: string | null; balance: number }[] };
const ERR: Record<string, string> = { not_found_at_provider: 'الرابط مش موجود عند مزود الدفع' };
const STATUS: Record<string, string> = { creating: 'بيتعمل…', open: 'مفتوح', paid: 'اتدفع (مستني تأكيد الإدارة)', cancelling: 'بيتلغي…', cancelled: 'اتلغى', expired: 'خلص وقته', failed: 'فشل', external: 'محتاج مراجعة' };
const usd = (minor: number) => '$' + (minor / 100).toFixed(2);

export function FamilyPayLinks({ me, familyId }: { me: Me; familyId: string }) {
  const allowed = me.permissions.includes('billing.recordPayment') && ['owner', 'admin', 'sales'].includes(me.user.role);
  const { resource, reload } = useResource(allowed ? 'paylinks:' + familyId : null, (s) => api<View>('GET', '/paylinks/families/' + familyId, undefined, s));
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<string | null>(null);
  const d = resource.status === 'ready' ? resource.data : null;
  const pending = !!d?.links?.some((l) => l.status === 'creating' || l.status === 'cancelling');
  useEffect(() => { if (!pending) return; const t = setTimeout(reload, 3000); return () => clearTimeout(t); }, [pending, reload, d]);
  if (!allowed || !d || !Array.isArray(d.links) || (!d.enabled && !d.links.length)) return null;
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setNotice(null); try { await fn(); reload(); } catch (e) { setNotice(errorText(e)); } finally { setBusy(false); } };
  const copy = (u: string) => { void navigator.clipboard?.writeText(u); setNotice('الرابط اتنسخ — ابعته لولي الأمر.'); };
  return <section className="card billing-panel" aria-labelledby={'paylinks-' + familyId}>
    <h3 id={'paylinks-' + familyId}>رابطات الدفع</h3>
    {d.enabled && (d.invoices ?? []).length > 0 && <ul className="plain-list">{d.invoices.map((i) => <li key={i.id}>فاتورة {i.period_start ?? ''} · متبقي {usd(i.balance)} <button type="button" disabled={busy} onClick={() => void act(() => api('POST', '/paylinks', { invoice_id: i.id }))}>اعمل رابط دفع</button></li>)}</ul>}
    {d.links.length > 0 && <ul className="plain-list">{d.links.map((l) => <li key={l.id}>
      {usd(l.amount)} · {STATUS[l.status] ?? 'غير معروف'}{l.error && l.status !== 'open' ? ` (${ERR[l.error] ?? 'حصلت مشكلة في الرابط'})` : ''} · {formatInstant(l.created_at)}
      {l.status === 'open' && l.url && <> <button type="button" className="billing-secondary" onClick={() => copy(l.url!)}>انسخ الرابط</button> <button type="button" className="billing-secondary" disabled={busy} onClick={() => void act(() => api('POST', '/paylinks/' + l.id + '/cancel'))}>إلغاء</button></>}
    </li>)}</ul>}
    {notice && <p role="status" className="billing-notice">{notice}</p>}
  </section>;
}

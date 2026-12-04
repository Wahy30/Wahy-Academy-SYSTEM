// المرحلة 3: مؤشرات الإعلانات ومطابقة ميتا بالأكاديمية — بتاريخ أول محادثة، بالدولار (المصري بسعر الصرف).
import { useState, type FormEvent } from 'react';
import { api, type Me } from '../../../web/api';
import { DataTable, ErrorState, LoadingState, StatusBadge } from '../../../web/components';
import { todayInCairo } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { MarketingAdsReport } from './MarketingAdsReport';

type Metric = { value: number | null; small_sample: boolean; reason: string | null };
interface Row {
  ad_account: string | null; campaign_id: string | null; adset_id: string | null; ad_id: string | null; name: string | null;
  meta: { spend_native_minor: number; spend_currency: string | null; spend_usd_minor: number | null; conversations: number; leads: number };
  system: { conversations: number; qualified: number; trials_booked: number; trials_attended: number; paid_families: number; first_payment_usd_minor: number | null };
  metrics: Record<string, Metric>; reconciliation: { conversations_gap: number; leads_vs_qualified_gap: number };
}
interface Report { level: string; rows: Row[]; total: Row }
export const canReadAdsReport = (me: Me) => ['owner', 'admin', 'marketing'].includes(me.user.role);
const usd = (m: number | null | undefined) => m == null || !Number.isFinite(m) ? 'غير متاح' : '$' + (m / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const REASON: Record<string, string> = { zero_denominator: 'غير متاح', missing_exchange_rate: 'ناقص سعر صرف', sales_cost_missing: 'ناقص مرتبات المبيعات والتسويق' };
function M({ m, kind = 'usd' }: { m?: Metric; kind?: 'usd' | 'ratio' | 'pct' }) {
  if (!m) return <>غير متاح</>;
  const v = m.value == null ? (REASON[m.reason ?? ''] ?? 'غير متاح') : kind === 'usd' ? usd(m.value) : kind === 'pct' ? Math.round(m.value * 100) + '%' : m.value.toFixed(2) + '×';
  return <>{v}{m.small_sample && m.value !== null && <span className="reports-small"> <StatusBadge>عينة صغيرة</StatusBadge></span>}</>;
}
const monthStart = () => todayInCairo().slice(0, 8) + '01';
export function AdsReport({ me }: { me: Me }) {
  // التسويق ليه شاشته (أرقام إعلانية بس) — التقرير الكامل ملوش غير المالك والإدارة (الخادم بيرد 403 لغيرهم).
  if (me.user.role === 'marketing') return <MarketingAdsReport />;
  return <FullAdsReport me={me} />;
}
function FullAdsReport({ me }: { me: Me }) {
  const [q, setQ] = useState(() => ({ from: monthStart(), to: todayInCairo(), level: 'campaign' }));
  const [draft, setDraft] = useState(q);
  const { resource, reload } = useResource<Report>(canReadAdsReport(me) ? JSON.stringify(q) : null, s => api('GET', '/reports/ads?' + new URLSearchParams(q), undefined, s));
  const apply = (e: FormEvent) => { e.preventDefault(); setQ(draft); };
  const label = (r: Row) => [r.name ?? r.campaign_id ?? 'من غير حملة', r.adset_id && q.level !== 'campaign' ? 'مجموعة ' + r.adset_id : null, r.ad_id ? 'إعلان ' + r.ad_id : null].filter(Boolean).join(' · ');
  const line = (r: Row, head: string, key: string) => <tr key={key}>
    <th scope="row">{head}{r.ad_account && <> <StatusBadge>{r.ad_account === 'egp' ? 'الحساب المصري' : 'الحساب الدولاري'}</StatusBadge></>}</th>
    <td>{usd(r.meta.spend_usd_minor)}</td><td>{r.meta.conversations}</td><td>{r.system.conversations}</td><td>{r.meta.leads}</td><td>{r.system.qualified}</td>
    <td>{r.system.trials_booked} / {r.system.trials_attended}</td><td>{r.system.paid_families}</td>
    <td><M m={r.metrics.cost_per_conversation} /></td><td><M m={r.metrics.cpql} /></td><td><M m={r.metrics.cost_per_trial_booked} /> / <M m={r.metrics.cost_per_trial_attended} /></td>
    <td><M m={r.metrics.cost_per_paid_family} /></td><td><M m={r.metrics.roas_first_month} kind="ratio" /></td>
    {r.metrics.cac !== undefined ? <td><M m={r.metrics.cac} /></td> : <td />}
  </tr>;
  if (!canReadAdsReport(me)) return <p role="alert">التقرير متاح للمالك والإدارة والتسويق بس.</p>;
  return <>
    <header className="reports-panel-heading"><h3>الإعلانات: ميتا جنب الأكاديمية</h3><p>الأسر محسوبة بتاريخ <strong>أول محادثة من الإعلان</strong>، والصرف لنفس الفترة. التحويل النهائي = أول دفعة. كل المبالغ بالدولار (المصري شامل ضريبة القيمة المضافة VAT ومصاريف البنك بسعر صرف اليوم).</p></header>
    <form noValidate className="reports-filter" onSubmit={apply}>
      <label>من<input type="date" value={draft.from} onChange={e => setDraft({ ...draft, from: e.target.value })} /></label>
      <label>لحد (مش شامل)<input type="date" value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} /></label>
      <label>المستوى<select value={draft.level} onChange={e => setDraft({ ...draft, level: e.target.value })}><option value="campaign">الحملة</option><option value="adset">المجموعة</option><option value="ad">الإعلان</option></select></label>
      <button type="submit">عرض</button><button type="button" className="link" onClick={reload}>تحديث</button>
    </form>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (resource.data.rows.length === 0 ? <p className="reports-note">مفيش صرف ولا محادثات من إعلانات في الفترة دي.</p> : <DataTable label="مؤشرات الإعلانات">
      <thead><tr><th scope="col">الحملة / الإعلان</th><th scope="col">الصرف</th><th scope="col">محادثات (ميتا)</th><th scope="col">محادثات (السيستم)</th><th scope="col">Leads (ميتا)</th><th scope="col">مؤهلين (السيستم)</th><th scope="col">تجارب محجوزة / حضرت</th><th scope="col">أسر دفعت</th><th scope="col">تكلفة المحادثة</th><th scope="col">CPQL</th><th scope="col">تكلفة التجربة (محجوزة / حاضرة)</th><th scope="col">تكلفة الأسرة المدفوعة</th><th scope="col">ROAS أول شهر</th><th scope="col">CAC (تكلفة اكتساب الأسرة)</th></tr></thead>
      <tbody>{resource.data.rows.map((r, i) => line(r, label(r), String(i)))}{line(resource.data.total, 'الإجمالي', 'total')}</tbody>
    </DataTable>)}
    <p className="reports-note">«ميتا» = اللي ميتا قالته (Insights). «السيستم» = اللي حصل فعلًا في الكروت. الفرق بينهم هو المطابقة. أقل من 20 حالة عليها «عينة صغيرة». CAC = (الصرف + مرتبات أقسام التسويق والمبيعات للشهر من شاشة المرتبات) ÷ الأسر المدفوعة — أوتوماتيك، ولو شهر مفيهوش مرتبات بيبان «ناقص تكلفة المبيعات».</p>
  </>;
}

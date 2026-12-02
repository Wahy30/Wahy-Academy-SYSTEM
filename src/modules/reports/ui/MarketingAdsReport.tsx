// شاشة التسويق للإعلانات: أرقام إعلانية فقط، شهر ثابت بتوقيت القاهرة (مصدرها /reports/marketing-ads). التقرير الكامل بـ CAC للمالك والإدارة بس.
import { useState, type FormEvent } from 'react';
import { api } from '../../../web/api';
import { DataTable, ErrorState, LoadingState, StatusBadge } from '../../../web/components';
import { todayInCairo } from '../../../web/format';
import { useResource } from '../../../web/useResource';

type Count = { value: number | null; small_sample: boolean };
type Metric = { value: number | null; small_sample: boolean; reason: string | null };
interface Row {
  campaign_id: string | null; name: string | null;
  spend: { native_minor: number; currency: 'USD' | 'EGP' | null; usd_minor: number | null };
  counts: Record<'conversations' | 'qualified' | 'trials_booked' | 'trials_attended' | 'paid_families', Count>;
  metrics: Record<string, Metric>;
}
interface Report { month: string; closed: boolean; k: number; rows: Row[]; total: Row & { metrics: Record<string, Metric> }; note: string }
const usd = (m: number | null) => m === null ? '—' : '$' + (m / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const REASON: Record<string, string> = { zero_denominator: '—', missing_exchange_rate: 'ناقص سعر صرف', missing_source: 'ناقص بيانات الصرف', incomplete_period: 'الشهر لسه مفتوح', source_limit_exceeded: 'غير متاح' };
function Small() { return <StatusBadge>عينة صغيرة</StatusBadge>; }
function C({ c }: { c?: Count }) { return !c ? <>—</> : c.small_sample ? <Small /> : <>{c.value}</>; }
function M({ m, kind = 'usd' }: { m?: Metric; kind?: 'usd' | 'ratio' | 'hours' }) {
  if (!m) return <>—</>;
  if (m.small_sample) return <Small />;
  if (m.value === null) return <>{REASON[m.reason ?? ''] ?? '—'}</>;
  return <>{kind === 'usd' ? usd(m.value) : kind === 'ratio' ? m.value.toFixed(1) + '×' : m.value.toFixed(2)}</>;
}
const thisMonth = () => todayInCairo().slice(0, 7);
export function MarketingAdsReport() {
  const [month, setMonth] = useState(thisMonth);
  const [draft, setDraft] = useState(month);
  const { resource, reload } = useResource<Report>(month, s => api('GET', '/reports/marketing-ads?' + new URLSearchParams({ month }), undefined, s));
  const apply = (e: FormEvent) => { e.preventDefault(); if (/^\d{4}-(0[1-9]|1[0-2])$/.test(draft)) setMonth(draft); };
  const line = (r: Row, head: string, key: string, hours?: Metric) => <tr key={key}>
    <th scope="row">{head}</th><td>{usd(r.spend.usd_minor)}</td>
    <td><C c={r.counts.conversations} /></td><td><C c={r.counts.qualified} /></td><td><C c={r.counts.trials_booked} /> / <C c={r.counts.trials_attended} /></td><td><C c={r.counts.paid_families} /></td>
    <td><M m={r.metrics.cost_per_conversation} /></td><td><M m={r.metrics.cost_per_qualified_lead} /></td>
    <td><M m={r.metrics.cost_per_trial_booked} /> / <M m={r.metrics.cost_per_trial_attended} /></td>
    <td><M m={r.metrics.cost_per_paying_family_ads_only} /></td><td><M m={r.metrics.roas_first_month} kind="ratio" /></td>
    <td>{hours ? <M m={hours} kind="hours" /> : '—'}</td>
  </tr>;
  return <>
    <header className="reports-panel-heading"><h3>الإعلانات (أرقام إعلانية فقط)</h3><p>شهر ثابت بتوقيت القاهرة. الأسر محسوبة بتاريخ <strong>أول محادثة من الإعلان</strong>. «تكلفة الأسرة الدافعة» هنا صرف إعلاني ÷ أسر دافعة، مش تكلفة الاكتساب الكاملة.</p></header>
    <form className="reports-filter" onSubmit={apply}>
      <label>الشهر<input type="month" value={draft} onChange={e => setDraft(e.target.value)} /></label>
      <button type="submit">عرض</button><button type="button" className="link" onClick={reload}>تحديث</button>
    </form>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (resource.data.rows.length === 0 ? <p className="reports-note">مفيش صرف ولا محادثات من إعلانات في الشهر ده. الصرف هنا من بيانات ميتا المتزامنة بس، والصرف اليدوي على مستوى الحساب مش داخل في التقرير ده.</p> : <DataTable label="مؤشرات الإعلانات للتسويق">
      <thead><tr><th scope="col">الحملة</th><th scope="col">الصرف</th><th scope="col">محادثات</th><th scope="col">مؤهلين</th><th scope="col">تجارب (حجز / حضور)</th><th scope="col">أسر دافعة</th>
        <th scope="col">تكلفة المحادثة</th><th scope="col">تكلفة المؤهل</th><th scope="col">تكلفة التجربة (حجز / حضور)</th><th scope="col">تكلفة الأسرة الدافعة (إعلانات فقط)</th><th scope="col">ROAS أول شهر</th><th scope="col">ساعات مضافة لكل دولار</th></tr></thead>
      <tbody>{resource.data.rows.map((r, i) => line(r, r.name ?? r.campaign_id ?? 'من غير حملة', String(i)))}{line(resource.data.total, 'الإجمالي', 'total', resource.data.total.metrics.hours_added_per_dollar)}</tbody>
    </DataTable>)}
    {resource.status === 'ready' && <p className="reports-note" data-spend-source>الصرف في التقرير ده من بيانات ميتا المتزامنة (على مستوى الحملة) بس؛ الصرف اليدوي على مستوى الحساب مش داخل فيه.</p>}
    {resource.status === 'ready' && <p className="reports-note">أقل من {resource.data.k} حالات عليها «عينة صغيرة» وبلا رقم. الشهر المفتوح بيعرض أعداد بس.</p>}
  </>;
}

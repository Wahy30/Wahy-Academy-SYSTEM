// شاشة التسويق للإعلانات: أرقام إعلانية فقط، شهر ثابت بتوقيت القاهرة (مصدرها /reports/marketing-ads). التقرير الكامل بـ CAC للمالك والإدارة بس.
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useState, type FormEvent } from 'react';
import { api } from '../../../web/api';
import { EmptyState, ErrorState, LoadingState, MonthField, StatusBadge } from '../../../web/ui/components';
import { currentReportMonth } from './periods';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { useResource } from '../../../web/useResource';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';

type Count = { value: number | null; small_sample: boolean };
type Metric = { value: number | null; small_sample: boolean; reason: string | null };
interface Row {
  campaign_id: string | null; name: string | null;
  spend: { native_minor: number; currency: 'USD' | 'EGP' | null; usd_minor: number | null };
  counts: Record<'conversations' | 'qualified' | 'trials_booked' | 'trials_attended' | 'paid_families', Count>;
  metrics: Record<string, Metric>;
}
interface Report { month: string; closed: boolean; k: number; rows: Row[]; total: Row & { metrics: Record<string, Metric> }; note: string }
const usd = (m: number | null | undefined) => m == null || !Number.isFinite(m) ? 'مش متاح' : '$' + (m / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const REASON: Record<string, string> = { zero_denominator: 'مش متاح', missing_exchange_rate: 'ناقص سعر صرف', missing_source: 'ناقص بيانات الصرف', incomplete_period: 'الشهر لسه مفتوح', source_limit_exceeded: 'مش متاح' };
function Small() { return <StatusBadge tone="warning">عينة صغيرة</StatusBadge>; }
function C({ c }: { c?: Count }) { return !c ? <>مش متاح</> : c.small_sample ? <Small /> : <>{c.value}</>; }
function M({ m, kind = 'usd' }: { m?: Metric; kind?: 'usd' | 'ratio' | 'hours' }) {
  if (!m) return <>مش متاح</>;
  if (m.small_sample) return <Small />;
  if (m.value == null) return <>{REASON[m.reason ?? ''] ?? 'مش متاح'}</>;
  return <>{kind === 'usd' ? usd(m.value) : kind === 'ratio' ? m.value.toFixed(1) + '×' : m.value.toFixed(2)}</>;
}
export function MarketingAdsReport() {
  const [month, setMonth] = useState(currentReportMonth);
  const [draft, setDraft] = useState(month);
  const { resource, reload } = useResource<Report>(month, s => api('GET', '/reports/marketing-ads?' + new URLSearchParams({ month }), undefined, s));
  const apply = (e: FormEvent) => { e.preventDefault(); if (/^\d{4}-(0[1-9]|1[0-2])$/.test(draft)) setMonth(draft); };
  type DisplayRow = { data: Row; heading: string; key: string; total?: boolean };
  const columns: ListColumn<DisplayRow>[] = [
    { key: 'name', label: 'الحملة', rowHeader: true, render: row => row.heading },
    { key: 'spend', label: 'الصرف', render: ({ data }) => usd(data.spend.usd_minor) },
    { key: 'conversations', label: 'محادثات', render: ({ data }) => <C c={data.counts.conversations}/> },
    { key: 'qualified', label: 'مؤهلين', render: ({ data }) => <C c={data.counts.qualified}/> },
    { key: 'trials', label: 'تجارب (حجز / حضور)', render: ({ data }) => <><C c={data.counts.trials_booked}/> / <C c={data.counts.trials_attended}/></> },
    { key: 'paid', label: 'أسر دافعة', render: ({ data }) => <C c={data.counts.paid_families}/> },
    { key: 'conversationCost', label: 'تكلفة المحادثة', render: ({ data }) => <M m={data.metrics.cost_per_conversation}/> },
    { key: 'qualifiedCost', label: 'تكلفة المؤهل', render: ({ data }) => <M m={data.metrics.cost_per_qualified_lead}/> },
    { key: 'trialCost', label: 'تكلفة التجربة (حجز / حضور)', render: ({ data }) => <><M m={data.metrics.cost_per_trial_booked}/> / <M m={data.metrics.cost_per_trial_attended}/></> },
    { key: 'paidCost', label: 'تكلفة الأسرة الدافعة (إعلانات فقط)', render: ({ data }) => <M m={data.metrics.cost_per_paying_family_ads_only}/> },
    { key: 'roas', label: 'ROAS أول شهر', render: ({ data }) => <M m={data.metrics.roas_first_month} kind="ratio"/> },
    { key: 'hours', label: 'ساعات مضافة لكل دولار', render: ({ data, total }) => total && data.metrics.hours_added_per_dollar
      ? <M m={data.metrics.hours_added_per_dollar} kind="hours"/> : 'مش متاح' },
  ];
  return <>
    <header className="reports-panel-heading"><h3>الإعلانات (أرقام إعلانية فقط)</h3><p>شهر ثابت بتوقيت القاهرة. الأسر محسوبة بتاريخ <strong>أول محادثة من الإعلان</strong>. «تكلفة الأسرة الدافعة» هنا صرف إعلاني ÷ أسر دافعة، مش تكلفة الاكتساب الكاملة.</p></header>
    <form noValidate className="reports-filter" onSubmit={apply}>
      <MonthField label="الشهر" value={draft} onChange={setDraft} />
      <ActionButton shape="legacy" reasonVisible={false} type="submit" label={<>عرض</>} /><RefreshButton onClick={reload} />
    </form>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (resource.data.rows.length === 0 ? <EmptyState className="reports-note" message={`مفيش صرف ولا محادثات من إعلانات في الشهر ده.`} /> : <ListView label="مؤشرات الإعلانات للتسويق" tableLayout="responsive" rowKey={row=>row.key} columns={columns.map(col=>({...col,headerScope:'col'}))}
      rows={[...resource.data.rows.map((data, i)=>({data,heading:data.name??data.campaign_id??'من غير حملة',key:String(i)})), {data:resource.data.total,heading:'الإجمالي',key:'total',total:true}]}/>)}
    {resource.status === 'ready' && <p className="reports-note" data-spend-source>الصرف في التقرير ده من بيانات ميتا المتزامنة على مستوى الحملة بس.</p>}
    {resource.status === 'ready' && <p className="reports-note">أقل من {resource.data.k} حالات عليها «عينة صغيرة» وبلا رقم. الشهر المفتوح بيعرض أعداد بس.</p>}
  </>;
}

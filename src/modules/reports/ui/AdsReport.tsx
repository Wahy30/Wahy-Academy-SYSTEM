// المرحلة 3: مؤشرات الإعلانات ومطابقة ميتا بالأكاديمية — بتاريخ أول محادثة، بالدولار (المصري بسعر الصرف).
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useState, type FormEvent } from 'react';
import { api, type Me } from '../../../web/api';
import { EmptyState, ErrorState, LoadingState, StatusBadge, UnavailablePage } from '../../../web/ui/components';
import { DateField } from '../../../web/ui/components';
import { FilterSelect } from '../../../web/control-panel/FilterControls';
import { todayInCairo } from '../../../web/format';
import { currentReportMonth } from './periods';
import { ListView, type ListColumn } from '../../../web/list/ListView';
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
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';
const usd = (m: number | null | undefined) => m == null || !Number.isFinite(m) ? 'مش متاح' : '$' + (m / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const REASON: Record<string, string> = { zero_denominator: 'مش متاح', missing_exchange_rate: 'ناقص سعر صرف', sales_cost_missing: 'ناقص مرتبات المبيعات والتسويق' };
function M({ m, kind = 'usd' }: { m?: Metric; kind?: 'usd' | 'ratio' | 'pct' }) {
  if (!m) return <>مش متاح</>;
  const v = m.value == null ? (REASON[m.reason ?? ''] ?? 'مش متاح') : kind === 'usd' ? usd(m.value) : kind === 'pct' ? Math.round(m.value * 100) + '%' : m.value.toFixed(2) + '×';
  return <>{v}{m.small_sample && m.value !== null && <span className="reports-small"> <StatusBadge tone="warning">عينة صغيرة</StatusBadge></span>}</>;
}

export function AdsReport({ me }: { me: Me }) {
  // التسويق ليه شاشته (أرقام إعلانية بس) — التقرير الكامل ملوش غير المالك والإدارة (الخادم بيرد 403 لغيرهم).
  if (me.user.role === 'marketing') return <MarketingAdsReport />;
  return <FullAdsReport me={me} />;
}
function FullAdsReport({ me }: { me: Me }) {
  const [q, setQ] = useState(() => {
    const now = new Date();
    return { from: currentReportMonth(now) + '-01', to: todayInCairo(now), level: 'campaign' };
  });
  const [draft, setDraft] = useState(q);
  const { resource, reload } = useResource<Report>(canReadAdsReport(me) ? JSON.stringify(q) : null, s => api('GET', '/reports/ads?' + new URLSearchParams(q), undefined, s));
  const apply = (e: FormEvent) => { e.preventDefault(); setQ(draft); };
  const label = (r: Row) => [r.name ?? r.campaign_id ?? 'من غير حملة', r.adset_id && q.level !== 'campaign' ? 'مجموعة ' + r.adset_id : null, r.ad_id ? 'إعلان ' + r.ad_id : null].filter(Boolean).join(' · ');
  type DisplayRow = { data: Row; heading: string; key: string };
  const columns: ListColumn<DisplayRow>[] = [
    { key: 'name', label: 'الحملة / الإعلان', rowHeader: true, render: ({ data, heading }) => <>
      {heading}{data.ad_account && <> <StatusBadge tone="neutral">{data.ad_account === 'egp' ? 'الحساب المصري' : 'الحساب الدولاري'}</StatusBadge></>}
    </> },
    { key: 'spend', label: 'الصرف', render: ({ data }) => usd(data.meta.spend_usd_minor) },
    { key: 'metaConversations', label: 'محادثات (ميتا)', render: ({ data }) => data.meta.conversations },
    { key: 'systemConversations', label: 'محادثات (السيستم)', render: ({ data }) => data.system.conversations },
    { key: 'leads', label: 'Leads (ميتا)', render: ({ data }) => data.meta.leads },
    { key: 'qualified', label: 'مؤهلين (السيستم)', render: ({ data }) => data.system.qualified },
    { key: 'trials', label: 'تجارب محجوزة / حضرت', render: ({ data }) => <>{data.system.trials_booked} / {data.system.trials_attended}</> },
    { key: 'paid', label: 'أسر دفعت', render: ({ data }) => data.system.paid_families },
    { key: 'conversationCost', label: 'تكلفة المحادثة', render: ({ data }) => <M m={data.metrics.cost_per_conversation}/> },
    { key: 'cpql', label: 'CPQL', render: ({ data }) => <M m={data.metrics.cpql}/> },
    { key: 'trialCost', label: 'تكلفة التجربة (محجوزة / حاضرة)', render: ({ data }) => <><M m={data.metrics.cost_per_trial_booked}/> / <M m={data.metrics.cost_per_trial_attended}/></> },
    { key: 'paidCost', label: 'تكلفة الأسرة المدفوعة', render: ({ data }) => <M m={data.metrics.cost_per_paid_family}/> },
    { key: 'roas', label: 'ROAS أول شهر', render: ({ data }) => <M m={data.metrics.roas_first_month} kind="ratio"/> },
    { key: 'cac', label: 'CAC (تكلفة اكتساب الأسرة)', render: ({ data }) => data.metrics.cac === undefined ? null : <M m={data.metrics.cac}/> },
  ];
  if (!canReadAdsReport(me)) return <UnavailablePage variant="section" reason="التقرير متاح للمالك والإدارة والتسويق بس." need="محتاجة صلاحية قراءة تقرير الإعلانات." />;
  return <>
    <header className="reports-panel-heading"><h3>الإعلانات: ميتا جنب الأكاديمية</h3><p>الأسر محسوبة بتاريخ <strong>أول محادثة من الإعلان</strong>، والصرف لنفس الفترة. التحويل النهائي = أول دفعة. كل المبالغ بالدولار (المصري شامل ضريبة القيمة المضافة VAT ومصاريف البنك بسعر صرف اليوم).</p></header>
    <form noValidate className="reports-filter" onSubmit={apply}>
      <DateField label="من" value={draft.from} onChange={v => setDraft({ ...draft, from: v })} />
      <DateField label="لحد (مش شامل)" value={draft.to} onChange={v => setDraft({ ...draft, to: v })} />
      <FilterSelect label="المستوى" value={draft.level} onChange={v => setDraft({ ...draft, level: v })} options={[{ value: 'campaign', label: 'الحملة' }, { value: 'adset', label: 'المجموعة' }, { value: 'ad', label: 'الإعلان' }]} />
      <ActionButton shape="legacy" reasonVisible={false} type="submit" label={<>عرض</>} /><RefreshButton onClick={reload} />
    </form>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (resource.data.rows.length === 0 ? <EmptyState className="reports-note" message={`مفيش صرف ولا محادثات من إعلانات في الفترة دي.`} /> : <ListView label="مؤشرات الإعلانات" tableLayout="responsive" rowKey={row=>row.key} columns={columns.map(col=>({...col,headerScope:'col'}))}
      rows={[...resource.data.rows.map((data, i)=>({data,heading:label(data),key:String(i)})), {data:resource.data.total,heading:'الإجمالي',key:'total'}]}/>)}
    <p className="reports-note">«ميتا» = اللي ميتا قالته (Insights). «السيستم» = اللي حصل فعلًا في الكروت. الفرق بينهم هو المطابقة. أقل من 20 حالة عليها «عينة صغيرة». CAC = (الصرف + مرتبات أقسام التسويق والمبيعات للشهر من شاشة المرتبات) ÷ الأسر المدفوعة — أوتوماتيك، ولو شهر مفيهوش مرتبات بيبان «ناقص تكلفة المبيعات».</p>
  </>;
}

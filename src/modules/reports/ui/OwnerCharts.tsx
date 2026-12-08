// Owner charts built only from the same responses as their tables. USD and EGP are always separate; unavailable stays «مش متاح».
import type { StageKey } from '../../../contracts/types';
import { FUNNEL_STAGES } from '../../pipeline/keys';
import { Bars, numberText } from './ReportComponents';
import { ChartFrame, LineChart } from './Charts';
import { formatMetric } from './decision-metrics-model';
import { paidOverNew, type Funnel, type RevenueSeries } from './client';

const monthLabel = (m: string) => m.slice(5) + '/' + m.slice(2, 4);
const CURRENCIES = ['USD', 'EGP'] as const;
const cell = (series: RevenueSeries, month: string, currency: 'USD' | 'EGP') => series.months.find(m => m.month === month)?.currencies?.find(c => c.currency === currency) ?? null;
const net = (series: RevenueSeries, month: string, currency: 'USD' | 'EGP') => series.months.find(m => m.month === month)?.currencies?.find(c => c.currency === currency)?.net ?? null;
// قرار أحمد (رِلي المنسق 5:06 ص): رقم الكارت = مجموع آخر 12 شهر، مش آخر شهر. نفس الجمع اللي في جدول «عرض البيانات».
// لو أي شهر مش متاح (مفيش قيد، أو مردود بصيغة قديمة) المجموع بيبقى «مش متاح» بدل رقم ناقص يبان كأنه كامل.
const total12 = (series: RevenueSeries, currency: 'USD' | 'EGP'): number | null => {
  let sum = 0;
  for (const m of series.months) {
    const v = net(series, m.month, currency);
    if (!m.recorded || v === null || m.unsupported) return null;
    sum += v;
  }
  return series.months.length ? sum : null;
};

export function RevenueSeriesChart({ series }: { series: RevenueSeries }) {
  const partial = series.current_month_partial ? series.to_month : null;
  const table = <table aria-label="الإيراد الشهري"><thead><tr><th>الشهر</th>{CURRENCIES.map(c => <th key={c}>صافي <bdi dir="ltr">{c}</bdi></th>)}{CURRENCIES.map(c => <th key={'cr' + c}>رصيد أسر (محوّل من دفعات) <bdi dir="ltr">{c}</bdi></th>)}{CURRENCIES.map(c => <th key={'rc' + c}>مرتجع نقدي من رصيد <bdi dir="ltr">{c}</bdi></th>)}</tr></thead>
    <tbody>{series.months.map(m => <tr key={m.month}><td><bdi dir="ltr">{m.month}</bdi>{m.month === partial ? ' (لسه مش كامل)' : ''}</td>
      {CURRENCIES.map(c => { const v = net(series, m.month, c); return <td key={c}>{!m.recorded || v === null ? 'مش متاح' : <bdi dir="ltr">{formatMetric(v, 'minor', c)}</bdi>}</td>; })}
      {CURRENCIES.map(c => { const x = cell(series, m.month, c); return <td key={'cr' + c}>{!m.recorded || x === null ? 'مش متاح' : <bdi dir="ltr">{formatMetric(x.reversed_to_credit, 'minor', c)}</bdi>}</td>; })}
      {CURRENCIES.map(c => { const x = cell(series, m.month, c); return <td key={'rc' + c}>{!m.recorded || x === null ? 'مش متاح' : <bdi dir="ltr">{formatMetric(x.refunded_from_credit, 'minor', c)}</bdi>}</td>; })}</tr>)}</tbody></table>;
  // عيب 8 ديسمبر: لما مفيش رقم لأي عملة، السطر كان بيتكرر مرة لكل عملة.
  const allUnavailable = CURRENCIES.every(c => total12(series, c) === null);
  return <ChartFrame id="revenue-series" table={table}>
    {allUnavailable && <p className="chart-total">إجمالي آخر 12 شهر: مش متاح</p>}
    {CURRENCIES.map(c => { const t = total12(series, c); return <section key={c} className="chart-currency" data-currency={c} aria-label={c}><h4><bdi dir="ltr">{c}</bdi></h4>
      {!allUnavailable && <p className="chart-total">إجمالي آخر 12 شهر: <strong data-total={c} data-value={t ?? ''}>{t === null ? 'مش متاح' : <bdi dir="ltr">{formatMetric(t, 'minor', c)}</bdi>}</strong></p>}
      <LineChart ariaLabel={`صافي الإيراد الشهري بعملة ${c}`} format={v => formatMetric(v, 'minor', c)}
        points={series.months.map(m => ({ label: monthLabel(m.month), value: m.recorded ? net(series, m.month, c) : null }))} /></section>; })}
    {series.months.some(m => m.unsupported) && <p className="chart-note" role="status">شهر أو أكتر ({series.months.filter(m => m.unsupported).map(m => m.month).join('، ')}) فيه مردودات قديمة بصيغة غير مدعومة، فرقمه مش متاح والباقي حقيقي.</p>}
    <p className="chart-note">الصافي = المقبوض − المردود − الدفعات الملغية (تصحيح نقدي أو تحويل لرصيد أسرة)، كل حاجة في شهر حدوثها. الرصيد المحوّل بيتخصم من الإيراد وبيتعرض لوحده، والمرتجع النقدي من الرصيد ده بيتعرض لوحده ومبيتحسمش من الإيراد تاني. كل عملة بمقياسها. الشهور قبل أول دفعة مسجلة مش متاحة (مش صفر).{partial ? ' الشهر الأخير لسه مش كامل.' : ''}</p>
  </ChartFrame>;
}

export function FunnelChart({ funnel: f, stageName, onStage }: { funnel: Funnel; stageName: (k: StageKey) => string; onStage?: (k: StageKey) => void }) {
  const conv = paidOverNew(f);
  const keys = FUNNEL_STAGES;
  const ev = f.evidence;
  // «منهم» بتتكتب مرة واحدة فوق، وبعدين بس عند المرحلة اللي رقمها بيتغير فيها — من غير تكرار.
  const notesFor = (k: StageKey, count: number | null, prev: number | null | undefined) => {
    if (!ev || count === null) return undefined;
    const parts: string[] = [];
    const u = ev.undocumented[k];
    const changed = (u ?? 0) !== (prev ?? 0) || k === 'paid';
    if (u !== null && u !== undefined && u > 0 && changed) parts.push(`منهم ${numberText(u)} من الـ${numberText(count)} مسارهم مش موثّق`);
    const d = ev.direct[k];
    if (d !== null && d !== undefined && d > 0) parts.push(`منهم ${numberText(d)} اشتراك مباشر مؤكد، وهو جزء من الـ${numberText(u ?? 0)} اللي مسارهم مش موثّق`);
    if (k === 'trial_attended') parts.push(ev.attendedDocumented === null ? 'الحضور مش متاح' : ev.attendedDocumented === 0 ? `ولا حضور موثّق من الـ${numberText(count)}` : `حضور موثّق: ${numberText(ev.attendedDocumented)} من الـ${numberText(count)}`);
    return parts.length ? parts.join(' · ') : undefined;
  };
  const bigGaps: string[] = [];
  for (let i = 1; i < keys.length; i++) {
    const prev = f.entered[keys[i - 1]!], cur = f.entered[keys[i]!];
    if (prev !== null && cur !== null && prev >= 10 && prev - cur >= Math.ceil(prev * 0.4))
      bigGaps.push(`بين «${stageName(keys[i - 1]!)}» و«${stageName(keys[i]!)}»: ${numberText(prev - cur)} أسرة من ${numberText(prev)} وقفت عند «${stageName(keys[i - 1]!)}»`);
  }
  const undocTotal = ev?.undocumented[keys[0]!] ?? null;
  const table = <table aria-label="قمع التحويل"><thead><tr><th>المرحلة</th><th>وصلها أو عدّاها</th><th>منهم مسارهم مش موثّق</th></tr></thead>
    <tbody>{keys.map(k => <tr key={k}><td>{stageName(k)}</td><td>{numberText(f.entered[k])}</td><td>{ev?.undocumented[k] === null || ev?.undocumented[k] === undefined ? 'مش متاح' : numberText(ev.undocumented[k]!)}</td></tr>)}</tbody></table>;
  return <>
    <p className="chart-note" data-funnel-caption>وصل المرحلة دي أو عدّاها.{undocTotal !== null && undocTotal > 0 ? <> منهم {numberText(undocTotal)} أسرة مسارها غير موثّق: مرحلتها الحالية «تجربة محجوزة» أو أبعد، ومفيش عندها أي ترحيل مسجّل لتجربة أو عرض.</> : null}</p>
    <ChartFrame id="funnel" table={table}><Bars label="قمع التحويل" onSelect={onStage ? (i) => onStage(keys[i]!) : undefined} items={keys.map((k, i) => ({ label: stageName(k), value: f.entered[k], note: notesFor(k, f.entered[k], i === 0 ? 0 : ev?.undocumented[keys[i - 1]!]) }))} /></ChartFrame>
    {bigGaps.length > 0 && <p className="chart-note" role="status" data-funnel-gap>فرق كبير بين مرحلتين: {bigGaps.join(' · ')}.</p>}
    <p className="chart-note" data-conversion>التحويل = وصل مدفوع ÷ أسر الكوهورت: <strong data-value={conv.percent ?? ''}>{conv.percent === null ? 'مش متاح' : <bdi dir="ltr">{numberText(conv.percent)}% ({numberText(conv.paid)} من {numberText(conv.newFamilies)})</bdi>}</strong> · محسوب على الأسر اللي أول محادثة ليها وقعت في الفترة.</p>
  </>;
}

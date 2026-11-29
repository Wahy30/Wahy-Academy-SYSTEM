// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { useState } from 'react';
import { api } from '../../../web/api';
import { addDays,cairoToday } from '../../../shared/time';
import { PageHeader, LoadingState, EmptyState, ErrorState, StatusBadge } from '../../../web/components';
import { formatDate, formatInstant } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { METRICS, basisLabel, formatMetric, reasonLabel, smallSample, suppressSample, validValue, type DecisionCurrency, type DecisionMetric, type DecisionMetricKey, type DecisionMetricsDto } from './decisionMetrics';
import type { SpendDayCoverage } from '../../../contracts/report-coverage';
import './decisionMetrics.css';

const keys = Object.keys(METRICS) as DecisionMetricKey[];
const currencies = ['USD', 'EGP'] as const;
const currencyLabel = { USD: 'الدولار الأمريكي', EGP: 'الجنيه المصري' };
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// One display predicate for both grouping and rendering; preserve privacy and null rules (CAC_LTV_REPORT_DESIGN.md:57,96,125).
const metricAvailable = (metric: DecisionMetric) => validValue(metric) && metric.unit === METRICS[metric.key].unit && !suppressSample(metric);
function MetricCard({ metric, currency }: { metric: DecisionMetric; currency: DecisionCurrency }) {
  const meta = METRICS[metric.key], suppressed = suppressSample(metric);
  const available = metricAvailable(metric);
  const basis = basisLabel(metric.basis);
  return <article className={available ? 'card decision-metric' : 'decision-metric decision-metric--unavailable'} data-metric={metric.key}><h3>{meta.label}</h3>
    <p className="decision-value">{available ? <bdi dir="ltr">{formatMetric(metric.value!, metric.unit, currency)}</bdi> : 'غير متاح'}</p>
    {!available && <p className="hint">{suppressed ? reasonLabel('privacy_suppressed') : reasonLabel(metric.reason_code)}</p>}
    {smallSample(metric) && <StatusBadge>عينة صغيرة</StatusBadge>}
    {available && basis && <p className="hint">{basis}</p>}
  </article>;
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Use the existing metric registry/order and missing/duplicate fallback; group only by display availability, never combine currencies.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
function SpendCoverage({coverage:c}:{coverage?:SpendDayCoverage|null}) {
  if(!c||c.basis!=='day_coverage_assumed_complete'||!Number.isSafeInteger(c.observed_days)||!Number.isSafeInteger(c.expected_days)||c.expected_days<28||c.expected_days>31||c.observed_days<0||c.observed_days>c.expected_days||c.day_coverage_complete!==(c.observed_days===c.expected_days)||c.reason_code!==(c.day_coverage_complete?null:c.observed_days===0?'missing_source':'incomplete_period'))
    return <p className="note decision-period" data-spend-coverage>تغطية أيام الإنفاق: غير متاحة</p>;
  return <p className="note decision-period" data-spend-coverage>تغطية أيام الإنفاق: <bdi dir="ltr">{c.observed_days}/{c.expected_days}</bdi> · {c.day_coverage_complete?'كل الأيام مرصودة (اكتمال مفترض)':c.observed_days===0?'لا توجد أيام مرصودة':'أيام ناقصة'}</p>;
}
function CurrencyMetrics({ currency, metrics, coverage }: { currency: DecisionCurrency; metrics: DecisionMetric[]; coverage?:SpendDayCoverage|null }) {
  const normalized = keys.map((key): DecisionMetric => {
    const matches = metrics.filter(m => m.key === key);
    return matches.length === 1 ? matches[0]! : { key, unit: METRICS[key].unit, value: null, availability: 'unavailable', reason_code: 'missing_input', n: null, small_sample: null, basis: '' };
  });
  const available = normalized.filter(metricAvailable), unavailable = normalized.filter(m => !metricAvailable(m));
  return <section className="decision-currency" aria-label={currency} data-currency={currency}><h3>{currencyLabel[currency]} <bdi dir="ltr">{currency}</bdi></h3>
    <SpendCoverage coverage={coverage} />
    <section className="decision-available" aria-label="المؤشرات المتاحة"><h4>المؤشرات المتاحة</h4>{available.length ? <div className="decision-grid">{available.map(metric => <MetricCard key={metric.key} currency={currency} metric={metric} />)}</div> : <p className="hint">لا توجد مؤشرات متاحة حاليًا.</p>}</section>
    {unavailable.length > 0 && <details className="decision-unavailable"><summary>غير متاحة الآن</summary><div className="decision-unavailable-list">{unavailable.map(metric => <MetricCard key={metric.key} currency={currency} metric={metric} />)}</div></details>}
  </section>;
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Supersedes the local-placeholder-only UI proposal for this pilot screen, not its release gates:
// pinned DASHBOARD-PHASE1-CAC-LTV-PAYBACK.md:35 and CAC_LTV_REPORT_DESIGN.md:31–41.
// The supplied endpoint DTO is newer; it is read-only, server-controlled and has no client-side totals.
export function DecisionMetrics() {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const [month,setMonth]=useState(()=>addDays(cairoToday(new Date()).slice(0,7)+'-01',-1).slice(0,7));
  const { resource, reload } = useResource<DecisionMetricsDto>(month?'decision-metrics:'+month:null, signal => api('GET', '/reports/decision-metrics?month='+encodeURIComponent(month), undefined, signal));
  const data = resource.status === 'ready' ? resource.data : null;
  const groups = currencies.flatMap(currency => {
    const matches = data?.currencies.filter(c => c.currency === currency) ?? [];
    return matches.length === 1 && matches[0]!.metrics.length > 0 ? [{ currency, metrics: matches[0]!.metrics }] : [];
  });
  const trials = data?.attended_trials;
  const hasTrials = trials !== undefined && validValue(trials) && trials.value! >= 0;
  return <section className="decision-screen" dir="rtl" aria-label="لوحة القرارات">
    <PageHeader title="لوحة القرارات" action={<button type="button" className="link" onClick={reload}>تحديث المؤشرات</button>}><p className="hint">اقتصاد اكتساب الأسر وقيمتها المحققة · اقتراح غير مؤكد من المالك</p></PageHeader>
    <label>الشهر (بتوقيت القاهرة) <input type="month" value={month} onChange={e=>setMonth(e.target.value)} /></label>
    {(resource.status === 'idle' || resource.status === 'loading') && <div className="card"><LoadingState /></div>}
    {resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {data && <>
      <p className="decision-period hint">الفترة: <bdi>{formatDate(data.period.from)}</bdi> إلى <bdi>{formatDate(data.period.to)}</bdi> (النهاية غير شاملة) · آخر رصد: <bdi>{formatInstant(data.as_of)}</bdi> بتوقيت القاهرة</p>
      <p className="note">كل عملة مستقلة. لا إجماليات مشتركة أو تحويل عملات. المؤشرات تأتي من النظام وفق إتاحة البيانات. اكتمال الإنفاق مفترض من وجود بيانات لكل يوم، وليس إثباتًا مستقلًا.</p>
      {data.meta_spend && <section className="card" aria-label="إنفاق Meta المحفوظ">
        <h3>إنفاق Meta المحفوظ</h3>
        <p className="decision-value">{data.meta_spend.total_minor === null ? 'لا توجد أيام محفوظة في الشهر ده' :
          <bdi dir="ltr">{formatMetric(data.meta_spend.total_minor, 'minor', 'USD')}</bdi>}</p>
        {data.meta_spend.observed_days > 0 && <p className="hint">{data.meta_spend.observed_days} يوم محفوظ من السحب التلقائي بالدولار.</p>}
        <p className="hint">الإنفاق يدخل في حساب تكلفة الاكتساب لما تكتمل بياناتها. قيمة العميل (LTV) تعتمد على بيانات العملاء والمدفوعات في وحي.</p>
      </section>}
      {groups.length === 0 && !hasTrials && <div className="card"><EmptyState message="لا توجد مؤشرات للفترة المحددة." /></div>}
      {groups.map(({ currency, metrics }) => <CurrencyMetrics key={currency} currency={currency} metrics={metrics} coverage={data.spend_coverage?.[currency]} />)}
      {trials && <section className="card decision-trials" aria-label="الترجمات"><h3>الترجمات</h3><p className="hint">افتراض غير مؤكد: التجارب الحاضرة</p><p className="decision-value">{hasTrials ? <bdi dir="ltr">{new Intl.NumberFormat('en-US').format(trials.value!)}</bdi> : 'غير متاح'}</p>{!hasTrials && <p className="hint">{reasonLabel(trials.reason_code)}</p>}</section>}
    </>}
  </section>;
}

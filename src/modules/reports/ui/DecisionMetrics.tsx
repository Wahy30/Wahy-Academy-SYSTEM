// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { Panel } from '../../../web/ui/Panel';
import { useState } from 'react';
import { api } from '../../../web/api';
import { completedReportMonth } from './periods';
import { PageHeader, LoadingState, EmptyState, ErrorState, MonthField, StatusBadge } from '../../../web/ui/components';
import { formatDate, formatInstant } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { METRICS, basisLabel, formatMetric, reasonLabel, smallSample, suppressSample, validValue, type DecisionCurrency, type DecisionMetric, type DecisionMetricKey, type DecisionMetricsDto } from './decision-metrics-model';
import type { SpendDayCoverage } from '../../../contracts/report-coverage';
import { ChartFrame, CompareBars, ProgressBar } from './Charts';
import './decisionMetrics.css';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';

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
  return <Panel as="article" variant={available ? 'card' : null} className={available ? 'decision-metric' : 'decision-metric decision-metric--unavailable'} data-metric={metric.key}><h3>{meta.label}</h3>
    <p className="decision-value">{available ? <bdi dir="ltr">{formatMetric(metric.value!, metric.unit, currency)}</bdi> : 'مش متاح'}</p>
    {!available && <p className="hint">{suppressed ? reasonLabel('privacy_suppressed') : reasonLabel(metric.reason_code)}</p>}
    {smallSample(metric) && <StatusBadge tone="warning">عينة صغيرة</StatusBadge>}
    {available && basis && <p className="hint">{basis}</p>}
  </Panel>;
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Use the existing metric registry/order and missing/duplicate fallback; group only by display availability, never combine currencies.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
function SpendCoverage({coverage:c}:{coverage?:SpendDayCoverage|null}) {
  if(!c||c.basis!=='day_coverage_assumed_complete'||!Number.isSafeInteger(c.observed_days)||!Number.isSafeInteger(c.expected_days)||c.expected_days<28||c.expected_days>31||c.observed_days<0||c.observed_days>c.expected_days||c.day_coverage_complete!==(c.observed_days===c.expected_days)||c.reason_code!==(c.day_coverage_complete?null:c.observed_days===0?'missing_source':'incomplete_period'))
    return <p className="note decision-period" data-spend-coverage>تغطية أيام الإنفاق: مش متاحة</p>;
  return <><ProgressBar label="أيام مسجلة" value={c.observed_days} max={c.expected_days} text={`${c.observed_days}/${c.expected_days}`} /><p className="chart-note">أيام مسجلة، مش دليل على دقة بيانات ميتا.</p>
    <p className="note decision-period" data-spend-coverage>تغطية أيام الإنفاق: <bdi dir="ltr">{c.observed_days}/{c.expected_days}</bdi> · {c.day_coverage_complete?'كل الأيام مرصودة (اكتمال مفترض)':c.observed_days===0?'مفيش أيام مرصودة':'أيام ناقصة'}</p></>;
}
function CacLtvChart({ currency, metrics }: { currency: DecisionCurrency; metrics: DecisionMetric[] }) {
  const parts = (['cac_full', 'ltv_cash'] as const).map(key => ({ key, m: metrics.find(x => x.key === key) }));
  const reason = (m?: DecisionMetric) => !m ? reasonLabel('missing_input') : suppressSample(m) ? reasonLabel('privacy_suppressed') : reasonLabel(m.reason_code);
  const ready = parts.every(p => p.m && metricAvailable(p.m));
  const rows = ready ? parts.map(p => ({ label: METRICS[p.key].label, value: p.m!.value!, text: formatMetric(p.m!.value!, p.m!.unit, currency) })) : [];
  const table = <table aria-label="تكلفة الاكتساب مقابل قيمة الأسرة"><thead><tr><th>المؤشر</th><th>القيمة</th></tr></thead><tbody>{rows.map(r => <tr key={r.label}><td>{r.label}</td><td><bdi dir="ltr">{r.text}</bdi></td></tr>)}</tbody></table>;
  return <section className="decision-chart" aria-label="تكلفة الاكتساب مقابل قيمة الأسرة" data-chart="cac-ltv">
    <h4>تكلفة الاكتساب مقابل قيمة الأسرة</h4>
    {ready ? <ChartFrame id={'cac-ltv-' + currency} table={table}><CompareBars ariaLabel={'تكلفة الاكتساب مقابل قيمة الأسرة ' + currency} items={rows} /></ChartFrame>
      : <div data-unavailable><p className="decision-value">مش متاح</p>{parts.filter(p => !p.m || !metricAvailable(p.m)).map(p => <p className="hint" key={p.key}>{METRICS[p.key].label}: {reason(p.m)}</p>)}</div>}
  </section>;
}
function CurrencyMetrics({ currency, metrics, coverage }: { currency: DecisionCurrency; metrics: DecisionMetric[]; coverage?:SpendDayCoverage|null }) {
  const normalized = keys.map((key): DecisionMetric => {
    const matches = metrics.filter(m => m.key === key);
    return matches.length === 1 ? matches[0]! : { key, unit: METRICS[key].unit, value: null, availability: 'unavailable', reason_code: 'missing_input', n: null, small_sample: null, basis: '' };
  });
  const available = normalized.filter(metricAvailable), unavailable = normalized.filter(m => !metricAvailable(m));
  return <section className="decision-currency" aria-label={currency} data-currency={currency}><h3>{currencyLabel[currency]} <bdi dir="ltr">{currency}</bdi></h3>
    <SpendCoverage coverage={coverage} />
    <CacLtvChart currency={currency} metrics={normalized} />
    <section className="decision-available" aria-label="المؤشرات المتاحة"><h4>المؤشرات المتاحة</h4>{available.length ? <div className="decision-grid">{available.map(metric => <MetricCard key={metric.key} currency={currency} metric={metric} />)}</div> : <EmptyState message={`مفيش مؤشرات متاحة دلوقتي.`} />}</section>
    {unavailable.length > 0 && <details className="decision-unavailable"><summary>مش متاحة الآن</summary><div className="decision-unavailable-list">{unavailable.map(metric => <MetricCard key={metric.key} currency={currency} metric={metric} />)}</div></details>}
  </section>;
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Supersedes the local-placeholder-only UI proposal for this pilot screen, not its release gates:
// pinned DASHBOARD-PHASE1-CAC-LTV-PAYBACK.md:35 and CAC_LTV_REPORT_DESIGN.md:31–41.
// The supplied endpoint DTO is newer; it is read-only, server-controlled and has no client-side totals.
export function DecisionMetrics() {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const [month,setMonth]=useState(()=>completedReportMonth());
  const { resource, reload } = useResource<DecisionMetricsDto>(month?'decision-metrics:'+month:null, signal => api('GET', '/reports/decision-metrics?month='+encodeURIComponent(month), undefined, signal));
  const data = resource.status === 'ready' ? resource.data : null;
  const groups = currencies.flatMap(currency => {
    const matches = data?.currencies.filter(c => c.currency === currency) ?? [];
    return matches.length === 1 && matches[0]!.metrics.length > 0 ? [{ currency, metrics: matches[0]!.metrics }] : [];
  });
  const trials = data?.attended_trials;
  const hasTrials = trials !== undefined && validValue(trials) && trials.value! >= 0;
  return <ScreenContainer className="decision-screen" width="reading" maxWidth="80rem" dir="rtl" label="لوحة القرارات">
    <PageHeader action={<RefreshButton onClick={reload} target="المؤشرات" />}><p className="hint">اقتصاد اكتساب الأسر وقيمتها المحققة</p></PageHeader>
    <MonthField label="الشهر (بتوقيت القاهرة)" value={month} onChange={setMonth} />
    {(resource.status === 'idle' || resource.status === 'loading') && <Panel as="div" ><LoadingState /></Panel>}
    {resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {data && <>
      <p className="decision-period hint">{formatDate(data.period.from, '') && formatDate(data.period.to, '') && <>الفترة: <bdi>{formatDate(data.period.from)}</bdi> إلى <bdi>{formatDate(data.period.to)}</bdi> النهاية مش شاملة</>}{formatInstant(data.as_of, undefined, '') && <>{formatDate(data.period.from, '') && formatDate(data.period.to, '') ? ' · ' : ''}آخر رصد: <bdi>{formatInstant(data.as_of)}</bdi> بتوقيت القاهرة</>}</p>
      <p className="note">كل عملة لوحدها. مفيش إجماليات مشتركة ولا تحويل عملات. المؤشرات بتيجي من النظام حسب البيانات المتاحة. اكتمال الإنفاق مفترض من وجود بيانات لكل يوم، مش إثبات مستقل.</p>
      {data.meta_spend && <Panel aria-label="إنفاق ميتا المحفوظ">
        <h3>إنفاق ميتا المحفوظ</h3>
        <p className="decision-value">{data.meta_spend.total_minor === null ? 'مفيش أيام محفوظة في الشهر ده' :
          <bdi dir="ltr">{formatMetric(data.meta_spend.total_minor, 'minor', 'USD')}</bdi>}</p>
        {data.meta_spend.observed_days > 0 && <p className="hint">{data.meta_spend.observed_days} يوم محفوظ من السحب التلقائي بالدولار.</p>}
        <p className="hint">الإنفاق يدخل في حساب تكلفة الاكتساب لما تكتمل بياناتها. قيمة الأسرة (LTV) تعتمد على بيانات الأسر والمدفوعات في وحي.</p>
      </Panel>}
      {groups.length === 0 && !hasTrials && <Panel as="div" ><EmptyState message="مفيش مؤشرات للفترة المحددة." /></Panel>}
      {groups.map(({ currency, metrics }) => <CurrencyMetrics key={currency} currency={currency} metrics={metrics} coverage={data.spend_coverage?.[currency]} />)}
      {trials && <Panel className="decision-trials" aria-label="الترجمات"><h3>الترجمات</h3><p className="hint">التجارب الحاضرة</p><p className="decision-value">{hasTrials ? <bdi dir="ltr">{new Intl.NumberFormat('en-US').format(trials.value!)}</bdi> : 'مش متاح'}</p>{!hasTrials && <p className="hint">{reasonLabel(trials.reason_code)}</p>}</Panel>}
    </>}
  </ScreenContainer>;
}

// Weekly and owner monthly reports (T10-06). Read-only views of existing server composites.
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { can } from '../../../web/access';
import { completedReportMonth } from './periods';
import { loadLabels, labelFor } from '../../../web/labels';
import { useResource } from '../../../web/useResource';
import { EmptyState, monthLabel } from '../../../web/ui/components';
import { loadMonthly, loadWeekly, type PeriodFunnel, type Ratio } from './client';
import { Bars, Metric, MetricFrame, MonthFilter, numberText, NumberValue, Period, ReportResult, SampleView } from './ReportComponents';
import { STAGE_DEFAULT_LABELS } from './FunnelReport';
import { STAGE_KEYS } from '../../../contracts/types';

/** العينة صغيرة؟ (نفس القاعدة في شاشة التقارير وكارت الرئيسية — الرقم لازم يبقى واحد في الاتنين). */
export const isSmallRatio=(r:{denominator:number|null;smallSample:boolean|null})=>r.smallSample===true||(r.denominator!==null&&r.denominator<5);
export const SMALL_SAMPLE_TEXT='عينة صغيرة جداً';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';
import { FormNotices } from '../../../web/form';
function RatioMetric({label,r}:{label:string;r:Ratio}){
  const sample=r.denominator===null||r.smallSample===null?null:{count:r.denominator,small_sample:r.smallSample};
  // QA 4 Dec 2026: نسبة على عينة ١ طلعت «4,200%» — رقم مش مفهوم. العينة الصغيرة بتتكتب صريحة بدل نسبة.
  if(isSmallRatio(r))
    return <MetricFrame label={label} sample={sample}>{SMALL_SAMPLE_TEXT}</MetricFrame>;
  return <Metric label={label} value={r.percent} unit="%" sample={sample}/>;
}
export function FunnelSummary({p}:{p:PeriodFunnel}){
  const f=p.funnel;
  // قرار 7 ديسمبر 2026: الشاشة كانت بتعرض ٣ مراحل بس، فمراحل فيها حركة (مشترك مستني الدفع، خسارة، عرض اتقدم)
  // كانت بتختفي والشهر يبان أحسن من حقيقته. كل مرحلة فيها حركة بتظهر، واللي مش في الواجهة المضغوطة تحت تفصيلة قابلة للفتح.
  const moved=STAGE_KEYS.filter(k=>(f.entered?.[k] ?? 0)>0);
  return <>{!f.available&&<FormNotices items={[{ key: 'reports-status', tone: 'reports', role: 'status', content: <>ملخص الفترة لسه بيتحسب. الأرقام مش متاحة، مش صفر.</> }]} />}
    <div className="reports-metric-grid">
      <Metric label="أسر دخلت مرحلة تجربة محجوزة" value={f.entered.trial_booked} unit="أسرة" sample={f.stageSamples.trial_booked}/>
      <Metric label="أسر حضرت التجربة" value={f.entered.trial_attended} unit="أسرة" sample={f.stageSamples.trial_attended}/>
      <Metric label="أسر دخلت مدفوع أو نشط" value={f.converted} unit="أسرة" sample={f.convertedSample} tone="positive"/>
      <RatioMetric label="اتحوّلوا ÷ حضروا التجربة" r={p.perAttended}/>
      <RatioMetric label="المدفوع ÷ المحادثات الجديدة" r={p.perNewConversation}/>
    </div>
    {moved.length>0&&<details className="reports-all-stages" open={moved.length<=3}><summary>كل المراحل اللي فيها حركة ({numberText(moved.length)})</summary>
      <Bars label="أسر دخلت كل مرحلة" items={moved.map(k=>({label:STAGE_DEFAULT_LABELS[k]??k,value:f.entered?.[k]??0,sample:f.stageSamples?.[k]}))}/>
    </details>}
    <p className="reports-note">نسب حركة الفترة بتاريخ الحدث، مش فوج متطابق. ممكن</p></>;
}
export function WeeklyReport({me}:{me:Me}){
  const data=useResource('weekly',s=>loadWeekly(me,s));
  return <><header className="reports-panel-heading"><h3>التقرير الأسبوعي</h3><p>آخر 7 أيام كاملة بتوقيت القاهرة.</p></header>
    <RefreshButton onClick={data.reload} />
    <ReportResult resource={data.resource} reload={data.reload}>{r=><><Period from={r.from} to={r.to}/><FunnelSummary p={r.current}/></>}</ReportResult></>;
}
export function MonthlyReport({me}:{me:Me}){
  const [month,setMonth]=useState(()=>completedReportMonth()),data=useResource(month,s=>loadMonthly(me,month,s)),
    labels=useResource(can(me,'account.self')?'report-stop-labels':null,s=>loadLabels('stop_reasons',s));
  const name=(key:string)=>labels.resource.status==='ready'&&labels.resource.data.some(l=>l.key===key)?labelFor(labels.resource.data,key):key;
  return <><header className="reports-panel-heading"><h3>تقرير المالك الشهري</h3><p>شهر كامل مقارنة بالشهر اللي قبله: الفانل والساعات وأسباب التوقف.</p></header><MonthFilter month={month} onApply={setMonth} onRefresh={data.reload}/>
    <ReportResult resource={data.resource} reload={data.reload}>{r=><><Period month={r.month}/>
      <section className="reports-subsection"><h3>الفانل <bdi>{monthLabel(r.month)}</bdi></h3><FunnelSummary p={r.current}/></section>
      <section className="reports-subsection"><h3>الفانل: الشهر اللي فات <bdi>{monthLabel(r.previousMonth)}</bdi></h3><FunnelSummary p={r.previous}/></section>
      <section className="reports-subsection"><h3>الساعات</h3>{r.current.hours===null?<FormNotices items={[{ key: 'reports-note', tone: 'reports', role: 'note', content: <>بيانات الساعات أكبر من حد القراءة الآمن، فمش متاحة.</> }]} />:
        <div className="reports-metric-grid">
          <Metric label="الساعات المضافة" value={r.current.hours.metrics.added_hours} unit="ساعة" tone="positive"/>
          <Metric label="الساعات الواقفة" value={r.current.hours.metrics.stopped_hours} unit="ساعة" tone="warning"/>
          <Metric label="الساعات آخر الشهر" value={r.current.hours.metrics.closing_hours} unit="ساعة"/>
          <Metric label="نسبة التوقف بالساعات" value={r.current.hours.metrics.hours_churn_percent} unit="%" tone="warning"/>
          <Metric label="نسبة التوقف بعدد الطلاب" value={r.current.hours.metrics.student_churn_percent} unit="%"/>
          <Metric label="عدد التغييرات" value={r.current.hours.changes}/>
          <Metric label="الساعات الواقفة الشهر اللي فات" value={r.previous.hours?.metrics.stopped_hours??null} unit="ساعة"/>
        </div>}</section>
      <section className="reports-subsection"><h3>أكتر أسباب التوقف</h3>{r.stopReasons===null?<FormNotices items={[{ key: 'reports-note', tone: 'reports', role: 'note', content: <>مش متاح.</> }]} />:!r.stopReasons.reasons.length?<EmptyState className="" message={`مفيش توقف مسجل في الشهرين.`} />:
        <ol className="reports-reason-list">{r.stopReasons.reasons.map(a=><li key={a.key}><strong>{name(a.key)}</strong>: <NumberValue value={a.count}/> حالة · <NumberValue value={a.hours}/> ساعة (الشهر اللي فات <NumberValue value={a.previousCount}/>)</li>)}</ol>}
        {r.stopReasons&&<SampleView sample={r.stopReasons.currentSample}/>}</section></>}</ReportResult></>;
}

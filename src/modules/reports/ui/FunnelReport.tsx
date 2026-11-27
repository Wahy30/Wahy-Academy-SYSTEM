import { useState } from 'react';
import type { Me } from '../../../web/api';
import { can } from '../../../web/access';
import { STAGE_KEYS, type StageKey } from '../../../contracts/types';
import { loadLabels } from '../../../web/labels';
import { useResource } from '../../../web/useResource';
import { loadFunnel, reportGaps } from './client';
import { Bars, defaultRange, GapPanel, Metric, Period, RangeFilter, ReportEmpty, ReportResult } from './ReportComponents';
// Match Core's STAGE_DEFAULT_LABELS (core/labels.ts) without importing its worker dependencies.
const STAGE_DEFAULT_LABELS: Record<StageKey, string> = {
  new_conversation: 'محادثة جديدة',
  qualified: 'عميل مؤهل',
  trial_booked: 'تجربة محجوزة',
  trial_attended: 'تجربة حضرت',
  offer_sent: 'عرض اتقدم',
  subscribed_unpaid: 'مشترك (مستني الدفع)',
  paid: 'مدفوع',
  active: 'مستمر',
  lost: 'خسارة',
  disqualified: 'غير مؤهل',
};
export function FunnelReport({me}:{me:Me}){
  const [range,setRange]=useState(defaultRange),data=useResource(JSON.stringify(range),s=>loadFunnel(me,range.from,range.to,s)),labels=useResource(can(me,'account.self')?'report-stage-labels':null,s=>loadLabels('stages',s));
  const stageName=(key:StageKey)=>(labels.resource.status==='ready'?labels.resource.data.find(l=>l.key===key)?.label:undefined)??STAGE_DEFAULT_LABELS[key]??key;
  return <><header className="reports-panel-heading"><h3>مراحل التحويل</h3><p>عدد الأسر المختلفة التي دخلت كل مرحلة خلال الفترة، بناءً على تاريخ الحدث.</p></header><RangeFilter range={range} onApply={setRange} onRefresh={()=>{data.reload();labels.reload();}}/>
    <ReportResult resource={data.resource} reload={data.reload}>{r=><><Period from={r.from} to={r.to}/><div className="reports-metric-grid"><Metric label="أسر دخلت مدفوع أو نشط" value={r.converted} unit="أسرة" sample={r.convertedSample} tone="positive"/></div><p className="reports-notice">الرقم مش عدد أول دفعة فعلية: الأسرة ممكن تتكرر في فترة تانية، وإنشاء كارت بدون انتقال لا يدخل في الحساب. الأعداد ليست فوجًا واحدًا ولا نسب تحويل.</p>
      {STAGE_KEYS.every(k=>r.entered[k]===0)&&r.converted===0&&<ReportEmpty message="مفيش انتقالات مراحل مسجلة خلال الفترة."/>}
      <section className="reports-subsection"><h3>الأسر الداخلة في كل مرحلة</h3><Bars label="عدد الأسر في كل مرحلة" items={STAGE_KEYS.map(k=>({label:stageName(k),value:r.entered[k],sample:r.stageSamples[k]}))}/></section></>}</ReportResult>
    <GapPanel items={[{label:'التحويل بتاريخ أول محادثة',value:reportGaps.cohortConversion,why:'الـ API الحالي يعتمد تاريخ الحدث فقط.'},{label:'التحويل لأول دفعة فعلية',value:reportGaps.firstPayment,why:'التمييز بين أول دفعة والتجديد غير متوفر.'},{label:'نسب التحويل',value:reportGaps.conversionRate,why:'مقام الفوج غير متاح، فلا يمكن حساب نسبة دقيقة.'}]}/>
  </>;
}

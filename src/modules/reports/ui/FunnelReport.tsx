import { ListView } from '../../../web/list/ListView';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { can } from '../../../web/access';
import { STAGE_KEYS, type StageKey } from '../../../contracts/types';
import { loadLabels } from '../../../web/labels';
import { useResource } from '../../../web/useResource';
import { loadFunnel, loadFunnelFamilies, reportGaps, type FunnelBasis } from './client';
import { FunnelChart } from './OwnerCharts';
import { Bars, defaultRange, GapPanel, Metric, numberText, Period, RangeFilter, ReportEmpty, ReportResult } from './ReportComponents';
import { FormNotices, RadioField } from '../../../web/form';
import { usePanelHistory } from '../../../web/use-panel-history';
import { LinkButton } from '../../../web/ui/actions';
// Match Core's STAGE_DEFAULT_LABELS (core/labels.ts) without importing its worker dependencies.
export const STAGE_DEFAULT_LABELS: Record<StageKey, string> = {
  new_conversation: 'محادثة جديدة',
  qualified: 'أسرة مؤهلة',
  trial_booked: 'تجربة محجوزة',
  trial_attended: 'تجربة حضرت',
  offer_sent: 'عرض اتقدم',
  subscribed_unpaid: 'مشترك (مستني الدفع)',
  paid: 'مدفوع',
  active: 'مستمر',
  lost: 'خسارة',
  disqualified: 'مش مؤهل',
};
export function FunnelReport({me,initialBasis}:{me:Me;initialBasis?:string}){
  // قرار 4 Dec 2026: من غير تحديد صريح، الأساس الافتراضي «بتاريخ أول محادثة» (نفس أرقام الرئيسية).
  const [range,setRange]=useState(defaultRange),[basis,setBasis]=useState<FunnelBasis>(initialBasis==='event_date'?'event_date':'first_conversation'),[openStage,setOpenStage]=useState<StageKey|null>(null),data=useResource(JSON.stringify([range,basis]),s=>loadFunnel(me,range.from,range.to,s,basis)),labels=useResource(can(me,'account.self')?'report-stage-labels':null,s=>loadLabels('stages',s));
  // 8 ديسمبر 2026: بانل الأسر في المرحلة بيدخل الهيستوري — الرجوع بيقفله ويفضل على التقرير.
  const stagePanel=usePanelHistory<string>(()=>setOpenStage(null));
  const dflt=defaultRange(),isDefaultRange=range.from===dflt.from&&range.to===dflt.to;
  const stageName=(key:StageKey)=>(labels.resource.status==='ready'?labels.resource.data.find(l=>l.key===key)?.label:undefined)??STAGE_DEFAULT_LABELS[key]??key;
  return <><header className="reports-panel-heading"><h3>مراحل التحويل</h3><p>{basis==='event_date'?'عدد الأسر المختلفة التي دخلت كل مرحلة خلال الفترة، بناءً على تاريخ الحدث (مش نفس أساس «أول محادثة» اللي في الرئيسية، فالأرقام ممكن تختلف).':'الأسر اللي أول محادثة ليها في الفترة، ووصلت لحد فين (بيحكم على الإعلانات).'}</p></header>
    <RadioField label="طريقة الحساب" name="funnel-basis" value={basis} options={[{value:'event_date',label:'بتاريخ الحدث'},{value:'first_conversation',label:'بتاريخ أول محادثة'}]} onChange={v=>setBasis(v as FunnelBasis)} />
    <RangeFilter range={range} onApply={setRange} onRefresh={()=>{data.reload();labels.reload();}}/>
    <ReportResult resource={data.resource} reload={data.reload}>{r=><><Period from={r.from} to={r.to}/>{isDefaultRange&&<p className="reports-note" data-default-range>دي الفترة الافتراضية (آخر ٣٠ يوم). بتتغير لما تختار فترة وتضغط «عرض التقرير».</p>}{!r.available&&<FormNotices items={[{ key: 'reports-status', tone: 'reports', role: 'status', content: <>ملخص الفترة دي لسه بيتحسب. جرّب تاني بعد شوية. الأرقام مش صفر، هي مش متاحة.</> }]} />}{r.available&&<><div className="reports-metric-grid"><Metric label="أسر دخلت مدفوع أو نشط" value={r.converted} unit="أسرة" sample={r.convertedSample} tone="positive"/>{r.basis==='first_conversation'&&<><Metric label="أسر أول محادثة في الفترة" value={r.cohortSize} unit="أسرة" sample={r.cohortSample}/><Metric label="نسبة اللي دفعوا من الفوج" value={r.conversionPercent} unit="%" sample={r.cohortSample} tone="positive"/></>}</div><FormNotices items={[{ key: 'reports-note', tone: 'reports', role: 'note', content: <>{r.basis==='first_conversation'?'الرقم مش عدد أول دفعة فعلية: الأسرة ممكن تتكرر في فترة تانية، وإنشاء بطاقة من غير انتقال مش داخل في الحساب. النسبة':'الرقم مش عدد أول دفعة فعلية: الأسرة ممكن تتكرر في فترة تانية، وإنشاء بطاقة من غير انتقال مش داخل في الحساب. الأعداد مش فوج واحد ولا نسب تحويل.'}</> }]} />
      {STAGE_KEYS.every(k=>r.entered[k]===0)&&r.converted===0&&<ReportEmpty message="مفيش انتقالات مراحل مسجلة خلال الفترة."/>}
      <section className="reports-subsection"><h3>الأسر الداخلة في كل مرحلة</h3>{r.basis==='first_conversation'?<><FunnelChart funnel={r} stageName={stageName} onStage={s=>{setOpenStage(s);stagePanel.openPanel(s);}}/>{stagePanel.open!==null&&openStage&&<StageFamiliesPanel me={me} from={range.from} to={range.to} stage={openStage} stageName={stageName} onClose={()=>{stagePanel.closePanel();setOpenStage(null);}}/>}</>:<Bars label="عدد الأسر في كل مرحلة" items={STAGE_KEYS.map(k=>({label:stageName(k),value:r.entered[k],sample:r.stageSamples[k]}))}/>}</section></>}</>}</ReportResult>
    <GapPanel items={[{label:'التحويل لأول دفعة فعلية',value:reportGaps.firstPayment,why:'التمييز بين أول دفعة والتجديد مش متوفر.'},{label:'نسب التحويل بتاريخ الحدث',value:reportGaps.conversionRate,why:'مفيش مقام فوج بتاريخ الحدث. النسبة متاحة بطريقة أول محادثة بس.'}]}/>
  </>;
}

// قايمة الأسر ورا الرقم (قرار الأربعة ٣:٤٤ م): العدد من السيرفر من نفس استعلام الرقم، والقايمة بتوريه.
const SOURCE_LABELS: Record<'event' | 'direct' | 'import', string> = { event: 'حدث', direct: 'مباشر', import: 'استيراد' };
export function StageFamiliesPanel({ me, from, to, stage, stageName, onClose }: { me: Me; from: string; to: string; stage: StageKey; stageName: (k: StageKey) => string; onClose: () => void }) {
  const res = useResource(JSON.stringify([from, to, stage]), (s) => loadFunnelFamilies(me, from, to, stage, s));
  return <section className="reports-subsection" aria-label={'أسر مرحلة ' + stageName(stage)}>
    <header className="reports-panel-heading"><h4>أسر «{stageName(stage)}»</h4><LinkButton type="button" onClick={onClose}>إغلاق القايمة</LinkButton></header>
    <ReportResult resource={res.resource} reload={res.reload}>{d => <>
      <p className="reports-note">نفس رقم المرحلة من نفس الاستعلام: {numberText(d.count)} أسرة.{d.returned < d.count ? ' بنعرض أول ' + numberText(d.returned) + ' بس، والباقي بنفس الترتيب.' : ''}</p>
      {d.families.length === 0 ? <FormNotices items={[{ key: 'reports-status', tone: 'reports', role: 'status', content: <>مفيش أسر في المرحلة دي خلال الفترة.</> }]} /> :
        <ListView label="أسر المرحلة" rows={d.families} rowKey={family=>family.id} tableLayout="responsive" columns={[
          { key: 'family', label: 'الأسرة', render: family => family.name ? <bdi dir="auto">{family.name}</bdi> : <>أسرة بدون اسم <span className="reports-note" dir="ltr">{family.id.slice(-4)}</span></> },
          { key: 'stage', label: 'المرحلة الحالية', render: family => stageName(family.current_stage) },
          { key: 'source', label: 'مصدر الدخول', render: family => SOURCE_LABELS[family.entry_source] },
        ]}/>}
    </>}</ReportResult>
  </section>;
}

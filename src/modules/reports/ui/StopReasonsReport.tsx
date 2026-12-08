import { ListView } from '../../../web/list/ListView';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { can } from '../../../web/access';
import { StatusBadge } from '../../../web/ui/components';
import { currentReportMonth } from './periods';
import { loadLabels, labelFor } from '../../../web/labels';
import { useResource } from '../../../web/useResource';
import { loadStopReasons } from './client';
import { MonthFilter, NumberValue, Period, ReportEmpty, ReportResult, SampleView } from './ReportComponents';
export function StopReasonsReport({me}:{me:Me}){
  const [month,setMonth]=useState(()=>currentReportMonth()),data=useResource(month,s=>loadStopReasons(me,month,s)),labels=useResource(can(me,'account.self')?'report-stop-labels':null,s=>loadLabels('stop_reasons',s));
  const name=(key:string)=>labels.resource.status==='ready'&&labels.resource.data.some(l=>l.key===key)?labelFor(labels.resource.data,key):key;
  const mark=(small:boolean|null)=>small===true?<span className="reports-small"><StatusBadge tone="warning">عينة صغيرة</StatusBadge></span>:small===null?<span className="reports-unavailable">مش متاح</span>:null;
  return <><header className="reports-panel-heading"><h3>أسباب التوقف</h3><p>عدد الحالات والساعات المفقودة بالإيقاف والتخفيض لكل سبب، مقارنة بالشهر السابق.</p></header><MonthFilter month={month} onApply={setMonth} onRefresh={()=>{data.reload();labels.reload();}}/>
    <ReportResult resource={data.resource} reload={data.reload}>{r=><><Period month={r.month}/><div className="reports-compare-period"><div><strong>الشهر الحالي <bdi>{r.month}</bdi></strong><SampleView sample={r.currentSample}/></div><div><strong>الشهر السابق <bdi>{r.previousMonth}</bdi></strong><SampleView sample={r.previousSample}/></div></div>
      {labels.resource.status!=='ready'&&<p className="reports-note">أسماء الأسباب مش متاحة دلوقتي، فبنعرض المفاتيح الأصلية بدلها.</p>}
      {!r.reasons.length?<ReportEmpty message="مفيش أسباب توقف مسجلة في الشهر الحالي أو اللي فات."/>:<><div className="reports-desktop-reasons"><ListView label="مقارنة أسباب التوقف" rows={r.reasons} rowKey={reason=>reason.key} tableLayout="plain" columns={[
        { key: 'reason', label: 'السبب', headerScope: 'col', rowHeader: true, render: reason => name(reason.key) },
        { key: 'count', label: 'الحالات الآن', headerScope: 'col', render: reason => <><NumberValue value={reason.count}/>{mark(reason.smallSample)}</> },
        { key: 'hours', label: 'الساعات الآن', headerScope: 'col', render: reason => <NumberValue value={reason.hours}/> },
        { key: 'previousCount', label: 'الحالات سابقًا', headerScope: 'col', render: reason => <><NumberValue value={reason.previousCount}/>{mark(reason.previousSmallSample)}</> },
        { key: 'previousHours', label: 'الساعات سابقًا', headerScope: 'col', render: reason => <NumberValue value={reason.previousHours}/> },
        { key: 'countDelta', label: 'فرق الحالات', headerScope: 'col', render: reason => <NumberValue value={reason.countDelta} signed/> },
        { key: 'hoursDelta', label: 'فرق الساعات', headerScope: 'col', render: reason => <NumberValue value={reason.hoursDelta} signed/> },
      ]}/></div>
      <div className="reports-mobile-reasons" role="list" aria-label="مقارنة أسباب التوقف">{r.reasons.map(a=><article role="listitem" key={a.key} className="reports-reason-card"><h4>{name(a.key)}</h4><dl>{[{label:'الحالات الآن',value:a.count,small:a.smallSample},{label:'الساعات الآن',value:a.hours},{label:'الحالات سابقًا',value:a.previousCount,small:a.previousSmallSample},{label:'الساعات سابقًا',value:a.previousHours},{label:'فرق الحالات',value:a.countDelta,signed:true},{label:'فرق الساعات',value:a.hoursDelta,signed:true}].map(v=><div key={v.label}><dt>{v.label}</dt><dd><NumberValue value={v.value} signed={v.signed}/>{v.small!==undefined&&mark(v.small)}</dd></div>)}</dl></article>)}</div></>}
      <p className="reports-note">عدد الحالات هو عدد سجلات التوقف حسب السبب، مش بالضرورة عدد طلاب مختلفين. الفرق = الحالي ناقص السابق. العينة الصغيرة أقل من 20 حالة.</p></>}</ReportResult>
  </>;
}

import { useState } from 'react';
import type { Me } from '../../../web/api';
import { can } from '../../../web/access';
import { DataTable, StatusBadge } from '../../../web/components';
import { todayInCairo } from '../../../web/format';
import { loadLabels, labelFor } from '../../../web/labels';
import { useResource } from '../../../web/useResource';
import { loadStopReasons } from './client';
import { MonthFilter, NumberValue, Period, ReportEmpty, ReportResult, SampleView } from './ReportComponents';
export function StopReasonsReport({me}:{me:Me}){
  const [month,setMonth]=useState(()=>todayInCairo().slice(0,7)),data=useResource(month,s=>loadStopReasons(me,month,s)),labels=useResource(can(me,'account.self')?'report-stop-labels':null,s=>loadLabels('stop_reasons',s));
  const name=(key:string)=>labels.resource.status==='ready'&&labels.resource.data.some(l=>l.key===key)?labelFor(labels.resource.data,key):key;
  const mark=(small:boolean|null)=>small===true?<span className="reports-small"><StatusBadge>عينة صغيرة</StatusBadge></span>:small===null?<span className="reports-unavailable">غير متاح</span>:null;
  return <><header className="reports-panel-heading"><h3>أسباب التوقف</h3><p>عدد الحالات والساعات المفقودة بالإيقاف والتخفيض لكل سبب، مقارنة بالشهر السابق.</p></header><MonthFilter month={month} onApply={setMonth} onRefresh={()=>{data.reload();labels.reload();}}/>
    <ReportResult resource={data.resource} reload={data.reload}>{r=><><Period month={r.month}/><div className="reports-compare-period"><div><strong>الشهر الحالي <bdi>{r.month}</bdi></strong><SampleView sample={r.currentSample}/></div><div><strong>الشهر السابق <bdi>{r.previousMonth}</bdi></strong><SampleView sample={r.previousSample}/></div></div>
      {labels.resource.status!=='ready'&&<p className="reports-note">أسماء الأسباب غير متاحة حاليًا؛ المفاتيح الأصلية معروضة بدلها.</p>}
      {!r.reasons.length?<ReportEmpty message="لا توجد أسباب توقف مسجلة في الشهر الحالي أو السابق."/>:<><div className="reports-desktop-reasons"><DataTable label="مقارنة أسباب التوقف"><thead><tr><th scope="col">السبب</th><th scope="col">الحالات الآن</th><th scope="col">الساعات الآن</th><th scope="col">الحالات سابقًا</th><th scope="col">الساعات سابقًا</th><th scope="col">فرق الحالات</th><th scope="col">فرق الساعات</th></tr></thead><tbody>{r.reasons.map(a=><tr key={a.key}><th scope="row">{name(a.key)}</th><td><NumberValue value={a.count}/>{mark(a.smallSample)}</td><td><NumberValue value={a.hours}/></td><td><NumberValue value={a.previousCount}/>{mark(a.previousSmallSample)}</td><td><NumberValue value={a.previousHours}/></td><td><NumberValue value={a.countDelta} signed/></td><td><NumberValue value={a.hoursDelta} signed/></td></tr>)}</tbody></DataTable></div>
      <div className="reports-mobile-reasons" role="list" aria-label="مقارنة أسباب التوقف">{r.reasons.map(a=><article role="listitem" key={a.key} className="reports-reason-card"><h4>{name(a.key)}</h4><dl>{[{label:'الحالات الآن',value:a.count,small:a.smallSample},{label:'الساعات الآن',value:a.hours},{label:'الحالات سابقًا',value:a.previousCount,small:a.previousSmallSample},{label:'الساعات سابقًا',value:a.previousHours},{label:'فرق الحالات',value:a.countDelta,signed:true},{label:'فرق الساعات',value:a.hoursDelta,signed:true}].map(v=><div key={v.label}><dt>{v.label}</dt><dd><NumberValue value={v.value} signed={v.signed}/>{v.small!==undefined&&mark(v.small)}</dd></div>)}</dl></article>)}</div></>}
      <p className="reports-note">عدد الحالات هو عدد سجلات التوقف حسب السبب، مش بالضرورة عدد طلاب مختلفين. الفرق من السيرفر = الحالي ناقص السابق. العينة الصغيرة أقل من 20 حالة.</p></>}</ReportResult>
  </>;
}

import { useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey, can } from '../../../web/access';
import { EmptyState, ErrorState, FilterBar, LoadingState, PageHeader, StatusBadge } from '../../../web/components';
import { loadLabels } from '../../../web/labels';
import { useResource } from '../../../web/useResource';
import { canReadFollowUp, canSeeStep, FOLLOWUP_LIMIT, followUpGaps, loadFollowUps, type FollowUpReason, type FollowUpRow } from './client';
import { FollowUpRows, reasonLabels, Unavailable } from './FollowUpRows';
type Filter=''|FollowUpReason;
const number=(n:number)=>n.toLocaleString('ar-EG');
function Count({label,value,tone='neutral'}:{label:string;value:number|null;tone?:'neutral'|'warning'}){return <article className={'followup-metric followup-tone-'+tone}><span>{label}</span><strong>{value===null?<Unavailable/>:number(value)}</strong></article>;}
function Gaps(){const items=[{label:'قائمة المهام الفعلية',value:followUpGaps.taskList,why:'المتاح حاليًا قائمة أسر تحتاج متابعة، وليس سجل المهام.'},{label:'المهام المكتملة',value:followUpGaps.completed,why:'لا يوجد سجل حالات متاح للواجهة.'},{label:'المهام الملغاة',value:followUpGaps.cancelled,why:'لا يوجد سجل إلغاء متاح للواجهة.'},{label:'إنهاء المهام وإعادة تعيينها',value:followUpGaps.taskActions,why:'لا توجد إجراءات معتمدة في الـ API.'},{label:'مهام المدرسين',value:followUpGaps.teacherTasks,why:'لم تُربط بالواجهة بعد.'},{label:'مهام وتنبيهات النظام',value:followUpGaps.systemTasks,why:'لم تُربط بالواجهة بعد.'},{label:'نتائج إضافية بعد الحد',value:followUpGaps.moreResults,why:'القائمة الحالية لا تدعم صفحات إضافية.'}];return <section className="followup-gaps"><h3>إدارة المهام — غير متاحة حاليًا</h3><div className="followup-gap-grid">{items.map(i=><div key={i.label}><strong>{i.label}</strong>{i.value===null&&<Unavailable/>}<p>{i.why}</p></div>)}</div></section>;}
export function FollowUp({me,onOpenFamily}:{me:Me;onOpenFamily:(id:string)=>void}){
  if(!canReadFollowUp(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <Screen key={JSON.stringify([me.user.id,accessKey(me)])} me={me} onOpenFamily={onOpenFamily}/>;
}
function Screen({me,onOpenFamily}:{me:Me;onOpenFamily:(id:string)=>void}){
  const [filter,setFilter]=useState<Filter>(''),data=useResource('family-followups',s=>loadFollowUps(me,s)),stages=useResource(can(me,'account.self')?'followup-stages':null,s=>loadLabels('stages',s)),sources=useResource(can(me,'account.self')?'followup-sources':null,s=>loadLabels('sources',s));
  function refresh(){data.reload();stages.reload();sources.reload();}
  const result=data.resource,rows=result.status==='ready'?result.data:null,visible=rows?.filter(r=>!filter||r.reason===filter),known=rows!==null&&rows.every(r=>r.reason!==null);
  const countReason=(reason:FollowUpReason)=>known&&rows!==null?rows.filter(r=>r.reason===reason).length:null;
  function open(id:string){if(canReadFollowUp(me)&&rows?.some(r=>r.id===id))onOpenFamily(id);}
  const catalogMissing=(rows:readonly FollowUpRow[])=>rows.some(r=>(r.stage!==null&&(stages.resource.status!=='ready'||!stages.resource.data.some(l=>l.key===r.stage)))||(r.source!==null&&(sources.resource.status!=='ready'||!sources.resource.data.some(l=>l.key===r.source))));
  return <section className="followup-screen" dir="rtl"><PageHeader title="المتابعات اليومية" action={<span className="followup-preview"><StatusBadge>قراءة فقط · متابعات الأسر</StatusBadge></span>}><p className="followup-intro">تابع الأسر اللي محتاجة تدخل بسبب موعد متابعة فات أو مسؤول غير فعال.</p></PageHeader>
    <section className="followup-panel"><header><h3>الأسر المحتاجة متابعة</h3><p className="followup-intro">القائمة من السيرفر حسب صلاحية حسابك. دي مش مرحلة الخسارة ولا سجل المهام.</p></header>
      <div className="followup-metrics"><Count label="الأسر في القائمة" value={rows?.length??null}/><Count label="موعد متابعة فات" value={countReason('next_step_overdue')} tone="warning"/><Count label="المسؤول غير فعال" value={countReason('assignee_inactive')} tone="warning"/><Count label="المهام المكتملة" value={followUpGaps.completed}/></div>
      <p className="followup-note">العدادات للنتائج المستلمة قبل الفلتر فقط، بحد أقصى {number(FOLLOWUP_LIMIT)} أسرة. سبب «المسؤول غير فعال» له أولوية عند اجتماع السببين؛ الأعداد ليست إجمالي النظام.</p>
      <FilterBar><label>سبب المتابعة<select value={filter} onChange={e=>setFilter(e.target.value as Filter)}><option value="">كل الأسباب</option><option value="next_step_overdue">{reasonLabels.next_step_overdue}</option><option value="assignee_inactive">{reasonLabels.assignee_inactive}</option></select></label><button type="button" className="followup-secondary" onClick={refresh}>تحديث المتابعات</button></FilterBar>
      {result.status==='error'?<div className="followup-state followup-error"><h3>تعذر تحميل المتابعات</h3><ErrorState message={result.message} retry={refresh}/></div>:result.status!=='ready'?<div className="followup-state"><LoadingState/><div className="followup-skeleton" aria-hidden="true"><span/><span/><span/></div></div>:<>
        {rows!==null&&catalogMissing(rows)&&<p className="followup-note">بعض أسماء المراحل أو المصادر غير متاحة من كتالوج الإعدادات.</p>}
        {rows!==null&&!known&&<p className="followup-note">بعض أسباب المتابعة غير متاحة؛ لذلك توزيع الأعداد حسب السبب غير متاح.</p>}
        {!visible?.length?<div className="followup-state"><strong>{rows?.length?'لا توجد نتائج مطابقة':'لا توجد أسر في القائمة'}</strong><EmptyState message={rows?.length?'اختار سبب متابعة تاني أو اعرض كل الأسباب.':'مفيش أسر محتاجة متابعة في النتائج الحالية.'}/></div>:<><p className="followup-note">المعروض: {number(visible.length)} أسرة</p><FollowUpRows rows={visible} stages={stages.resource.status==='ready'?stages.resource.data:[]} sources={sources.resource.status==='ready'?sources.resource.data:[]} showStep={canSeeStep(me)} onOpen={open}/></>}
      </>}
      <p className="followup-note">فتح كارت الأسرة ينقلك لشاشة الأسر الموجودة وصلاحياتها الحالية. مفيش تعديل أو إنهاء مهام من هنا.</p>
    </section><Gaps/>
  </section>;
}

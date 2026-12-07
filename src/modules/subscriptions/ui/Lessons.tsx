import { useRef, useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey, permissionScope } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { ErrorState, LoadingState, PageHeader, UnavailablePage } from '../../../web/components';
import { getLesson, lessonLabels, listLessons, ownLessonTeacher, readLessons } from './client';
import { defaultLessons } from './validation';
import { LessonFilters, LessonList } from './LessonList';
import { LessonDetail } from './LessonDetail';
import { useSubscriptionMutation } from './useSubscriptionMutation';
import type { Teacher } from '../../teachers/ui/client';
import type { Lesson, LessonAction, LessonLabels, LessonQuery, Limited } from './types';
// م٤: الحصة المفتوحة مسار (`#/lessons/<id>`) مش state جوه الشاشة — الرابط المباشر وإعادة التحميل بيفتحوا الحصة،
// والسجل بيتقرا من `GET /lessons/:id` بنفس شكل صف القايمة.
export function Lessons({me,record,onOpen,onBack}:{me:Me;record?:string;onOpen:(id:string)=>void;onBack:()=>void}){
  if(!readLessons(me))return <UnavailablePage variant="section" need="محتاجة صلاحية قراءة الحصص." />;
  return <LessonScreen key={me.user.id+accessKey(me)} me={me} record={record} onOpen={onOpen} onBack={onBack}/>;
}
function LessonScreen({me,record,onOpen,onBack}:{me:Me;record?:string;onOpen:(id:string)=>void;onBack:()=>void}){
  const [query,setQuery]=useState(defaultLessons),ownScope=permissionScope(me,'subscriptions.read')==='own';
  const detail=useResource(record??null,s=>getLesson(me,record!,s));
  const selected=record&&detail.resource.status==='ready'?detail.resource.data:null;
  const own=useResource(ownScope?'own-teacher':null,s=>ownLessonTeacher(me,s));
  const labels=useResource('lesson-labels',s=>lessonLabels(me,s),60_000); // أداء: أسماء الحصص بتتغير نادرًا؛ دقيقة كاش بدل طلب في كل فتح
  const teacher=own.resource.status==='ready'?own.resource.data:null;
  const list=useResource(!record&&(!ownScope||teacher)?JSON.stringify([query,teacher?.id??null]):null,s=>listLessons(me,query,teacher,s,undefined,true)); // الأحدث الأول (زي أودو)
  const mutation=useSubscriptionMutation(me,teacher);
  // رد متأخر (حفظ رابط، مراجعة، تأجيل) بيحدّث الحصة المفتوحة بس، ومبيفتحش تفاصيل لو المستخدم رجع للقايمة.
  // رد متأخر (حفظ رابط، مراجعة، تأجيل): نفس الحصة ← نحدّث السجل المفتوح؛ تأجيل بيرجّع حصة جديدة ← ننتقل لمسارها.
  const keep=(l:Lesson)=>{if(!record)return;if(l.rescheduled_to_id===record&&l.id!==record){onOpen(l.id);return;}detail.reload();};
  const submit=async(a:LessonAction):Promise<boolean>=>{if(!selected)return false;const result=await mutation.run(selected,a);if(result){keep(result.lesson);list.reload();}return !!result;};
  const review=async()=>{const result=await mutation.review();if(result){keep(result.lesson);list.reload();}};
  return <section dir="rtl" className="coordination-subscriptions"><PageHeader/>{ownScope&&own.resource.status==='error'?<ErrorState message={own.resource.message} retry={own.reload}/>:ownScope&&!teacher?<LoadingState/>:labels.resource.status==='error'?<ErrorState message={labels.resource.message} retry={labels.reload}/>:labels.resource.status!=='ready'?<LoadingState/>:record?detail.resource.status==='error'?<ErrorState message={detail.resource.message} retry={detail.reload}/>:!selected?<LoadingState/>:<div key="lesson-detail"><button type="button" className="link" disabled={mutation.locked} onClick={onBack}>رجوع للحصص</button>{(mutation.phase==='conflict'||mutation.phase==='uncertain')&&<button type="button" onClick={()=>void review()}>مراجعة الحصة من النظام</button>}{mutation.busy&&<LoadingState/>}<LessonDetail me={me} lesson={selected} own={teacher} labels={labels.resource.data} locked={mutation.locked} onSubmit={submit} message={mutation.message} onUpdated={l=>{keep(l);list.reload();}}/></div>:<div key="lesson-list"><LessonFilters query={query} labels={labels.resource.data} own={ownScope} onApply={setQuery}/>{list.resource.status==='ready'?<PagedLessons me={me} base={list.resource.data} query={query} own={teacher} labels={labels.resource.data} onOpen={l=>onOpen(l.id)}/>:list.resource.status==='error'?<ErrorState message={list.resource.message} retry={list.reload}/>:<LoadingState/>}</div>}</section>;
}

// صفحات بمؤشر: «عرض المزيد» بيجيب الصفحة اللي بعد آخر صف (starts_at,id) بنفس الفلاتر، ويضيفها تحت. أي تغيير في القايمة الأساسية (فلتر/تحديث) بيبدأ من الأول.
export function PagedLessons({me,base,query,own,labels,onOpen}:{me:Me;base:Limited<Lesson>;query:LessonQuery;own:Teacher|null;labels:LessonLabels;onOpen:(l:Lesson)=>void}){
  const [st,setSt]=useState<{base:Limited<Lesson>;rows:Lesson[];next:Limited<Lesson>['next'];busy:boolean;error:boolean}|null>(null);
  const run=useRef(0);
  const cur=st&&st.base===base?st:{base,rows:base.rows,next:base.next,busy:false,error:false};
  const more=async()=>{
    if(!cur.next||cur.busy)return;const mine=++run.current,ctrl=new AbortController();
    setSt({...cur,busy:true,error:false});
    try{
      const page=await listLessons(me,query,own,ctrl.signal,cur.next,true);
      if(mine!==run.current)return;
      const seen=new Set(cur.rows.map(r=>r.id)),rows=[...cur.rows,...page.rows.filter(r=>!seen.has(r.id))];
      setSt({base,rows,next:page.next,busy:false,error:false});
    }catch{if(mine===run.current)setSt({...cur,busy:false,error:true});}
  };
  return <LessonList me={me} data={{...cur.base,rows:cur.rows,limitReached:cur.next!==undefined}} labels={labels} onOpen={onOpen} onMore={cur.next?()=>void more():undefined} moreBusy={cur.busy} moreError={cur.error}/>;
}

import { ActionButton, LOCAL_ACTION } from '../../../web/actions/ActionButton';
import { useRef, useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey, permissionScope } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { ErrorState, LoadingState, PageHeader, UnavailablePage } from '../../../web/components';
import { getLesson, lessonLabels, listLessons, ownLessonTeacher, readLessons } from './client';
import { defaultLessons } from './validation';
import { LessonFilters, LessonList } from './LessonList';
import { LessonDetail } from './LessonDetail';
import { Pager, rangeText } from '../../../web/control-panel/Pager';
import { useSubscriptionMutation } from './useSubscriptionMutation';
import type { Teacher } from '../../teachers/ui/client';
import type { Lesson, LessonAction, LessonLabels, LessonQuery, Limited } from './types';
import { LinkButton } from '../../../web/actions';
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
  return <section dir="rtl" className="coordination-subscriptions"><PageHeader/>{ownScope&&own.resource.status==='error'?<ErrorState code={own.resource.code} read network={own.resource.network} retry={own.reload}/>:ownScope&&!teacher?<LoadingState/>:labels.resource.status==='error'?<ErrorState code={labels.resource.code} read network={labels.resource.network} retry={labels.reload}/>:labels.resource.status!=='ready'?<LoadingState/>:record?detail.resource.status==='error'?<ErrorState code={detail.resource.code} read network={detail.resource.network} retry={detail.reload}/>:!selected?<LoadingState/>:<div key="lesson-detail"><LinkButton type="button" disabled={mutation.busy} onClick={onBack}>رجوع للحصص</LinkButton>{mutation.showReview&&<ActionButton shape="legacy" reasonVisible={false} label="مراجعة الحصة من النظام" action={LOCAL_ACTION} onClick={()=>void review()} />}{mutation.busy&&<LoadingState/>}<LessonDetail me={me} lesson={selected} own={teacher} labels={labels.resource.data} locked={mutation.submitDisabled} busy={mutation.busy} submitDisabled={mutation.submitDisabled} onSubmit={submit} message={mutation.message} onUpdated={l=>{keep(l);list.reload();}}/></div>:<div key="lesson-list"><LessonFilters query={query} labels={labels.resource.data} own={ownScope} onApply={setQuery}/>{list.resource.status==='ready'?<PagedLessons me={me} base={list.resource.data} query={query} own={teacher} labels={labels.resource.data} onOpen={l=>onOpen(l.id)}/>:list.resource.status==='error'?<ErrorState code={list.resource.code} read network={list.resource.network} retry={list.reload}/>:<LoadingState/>}</div>}</section>;
}

// ترقيم صفحة-بصفحة بمؤشر السيرفر (قرار المالك ٨ ديسمبر ٢٠٢٦: «1-100 من 272» + أسهم، مش «عرض المزيد»).
// كل صفحة بتتحل مكان اللي قبلها، والرجوع بيرجع للمؤشر اللي دخل بيه الموظف الصفحة اللي قبلها.
export function PagedLessons({me,base,query,own,labels,onOpen}:{me:Me;base:Limited<Lesson>;query:LessonQuery;own:Teacher|null;labels:LessonLabels;onOpen:(l:Lesson)=>void}){
  type Pg={after:Limited<Lesson>['next'];offset:number};
  const [st,setSt]=useState<{base:Limited<Lesson>;rows:Lesson[];next:Limited<Lesson>['next'];pages:Pg[];busy:boolean;error:boolean}|null>(null);
  const run=useRef(0);
  const cur=st&&st.base===base?st:{base,rows:base.rows??[],next:base.next,pages:[{after:undefined,offset:0}],busy:false,error:false};
  const go=async(pages:Pg[])=>{
    if(cur.busy)return;const mine=++run.current,ctrl=new AbortController();
    setSt({...cur,busy:true,error:false});
    try{
      const page=await listLessons(me,query,own,ctrl.signal,pages[pages.length-1]!.after,false);
      if(mine!==run.current)return;
      setSt({base,rows:page.rows,next:page.next,pages,busy:false,error:false});
    }catch{if(mine===run.current)setSt({...cur,busy:false,error:true});}
  };
  const rows=cur.rows??[],last=cur.pages[cur.pages.length-1]!;
  const note=!cur.next?(cur.pages.length>1||cur.base.total===undefined?'دي آخر صفحة':undefined):undefined;
  return <><LessonList me={me} data={{...cur.base,rows,limitReached:false}} labels={labels} onOpen={onOpen}/>
    <Pager label={rangeText(rows.length?last.offset+1:0,last.offset+rows.length,cur.base.total)} canPrev={cur.pages.length>1} canNext={!!cur.next} prevReason={cur.busy?'بيتم تحميل الصفحة':null} nextReason={cur.busy?'بيتم تحميل الصفحة':null} note={note} onPrev={()=>{if(cur.pages.length>1)void go(cur.pages.slice(0,-1));}} onNext={()=>{if(cur.next)void go([...cur.pages,{after:cur.next,offset:last.offset+rows.length}]);}}/>
    {cur.error&&<p role="alert" className="hint">تعذر تحميل الصفحة. اضغط نفس السهم تاني — الصفحة اللي انت عليها ما اتغيرتش.</p>}</>;
}

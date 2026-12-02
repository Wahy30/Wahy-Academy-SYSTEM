import { useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey, permissionScope } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { ErrorState, LoadingState, PageHeader } from '../../../web/components';
import { lessonLabels, listLessons, ownLessonTeacher, readLessons } from './client';
import { defaultLessons } from './validation';
import { LessonFilters, LessonList } from './LessonList';
import { LessonDetail } from './LessonDetail';
import { useSubscriptionMutation } from './useSubscriptionMutation';
import type { Lesson, LessonAction } from './types';
export function Lessons({me}:{me:Me}){
  if(!readLessons(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <LessonScreen key={me.user.id+accessKey(me)} me={me}/>;
}
function LessonScreen({me}:{me:Me}){
  const [query,setQuery]=useState(defaultLessons),ownScope=permissionScope(me,'subscriptions.read')==='own';
  const [selected,setSelected]=useState<Lesson|null>(null);
  const own=useResource(ownScope?'own-teacher':null,s=>ownLessonTeacher(me,s));
  const labels=useResource('lesson-labels',s=>lessonLabels(me,s));
  const teacher=own.resource.status==='ready'?own.resource.data:null;
  const list=useResource(!ownScope||teacher?JSON.stringify([query,teacher?.id??null]):null,s=>listLessons(me,query,teacher,s));
  const mutation=useSubscriptionMutation(me,teacher);
  // رد متأخر (حفظ رابط، مراجعة، تأجيل) بيحدّث الحصة المفتوحة بس، ومبيفتحش تفاصيل لو المستخدم رجع للقايمة.
  const keep=(l:Lesson)=>setSelected(cur=>cur&&(cur.id===l.id||cur.rescheduled_to_id===l.id)?l:cur);
  const submit=async(a:LessonAction)=>{if(!selected)return;const result=await mutation.run(selected,a);if(result){keep(result.lesson);list.reload();}};
  const review=async()=>{const result=await mutation.review();if(result){keep(result.lesson);list.reload();}};
  return <section dir="rtl" className="coordination-subscriptions"><PageHeader title="الحصص"/>{ownScope&&own.resource.status==='error'?<ErrorState message={own.resource.message} retry={own.reload}/>:ownScope&&!teacher?<LoadingState/>:labels.resource.status==='error'?<ErrorState message={labels.resource.message} retry={labels.reload}/>:labels.resource.status!=='ready'?<LoadingState/>:selected?<div key="lesson-detail"><button type="button" className="link" disabled={mutation.locked} onClick={()=>setSelected(null)}>رجوع للحصص</button>{mutation.message&&<ErrorState message={mutation.message}/>} {(mutation.phase==='conflict'||mutation.phase==='uncertain')&&<button type="button" onClick={()=>void review()}>مراجعة الحصة من السيرفر</button>}{mutation.busy&&<LoadingState/>}<LessonDetail me={me} lesson={selected} own={teacher} labels={labels.resource.data} locked={mutation.locked} onSubmit={a=>void submit(a)} onUpdated={l=>{keep(l);list.reload();}}/></div>:<div key="lesson-list"><LessonFilters query={query} labels={labels.resource.data} own={ownScope} onApply={setQuery}/>{list.resource.status==='ready'?<LessonList me={me} data={list.resource.data} labels={labels.resource.data} onOpen={setSelected}/>:list.resource.status==='error'?<ErrorState message={list.resource.message} retry={list.reload}/>:<LoadingState/>}</div>}</section>;
}

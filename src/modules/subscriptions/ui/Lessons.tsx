import { useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey, permissionScope } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { ErrorState, LoadingState, PageHeader } from '../../../web/components';
import { lessonLabels, listLessons, ownLessonTeacher, readLessons } from './client';
import { defaultLessons } from './validation';
import { LessonFilters, LessonList } from './LessonList';
export function Lessons({me}:{me:Me}){
  if(!readLessons(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <LessonScreen key={me.user.id+accessKey(me)} me={me}/>;
}
function LessonScreen({me}:{me:Me}){
  const [query,setQuery]=useState(defaultLessons),ownScope=permissionScope(me,'subscriptions.read')==='own';
  const own=useResource(ownScope?'own-teacher':null,s=>ownLessonTeacher(me,s));
  const labels=useResource('lesson-labels',s=>lessonLabels(me,s));
  const teacher=own.resource.status==='ready'?own.resource.data:null;
  const list=useResource(!ownScope||teacher?JSON.stringify([query,teacher?.id??null]):null,s=>listLessons(me,query,teacher,s));
  return <section dir="rtl" className="coordination-subscriptions"><PageHeader title="الحصص"/>{ownScope&&own.resource.status==='error'?<ErrorState message={own.resource.message} retry={own.reload}/>:ownScope&&!teacher?<LoadingState/>:labels.resource.status==='error'?<ErrorState message={labels.resource.message} retry={labels.reload}/>:labels.resource.status!=='ready'?<LoadingState/>:<><LessonFilters query={query} labels={labels.resource.data} own={ownScope} onApply={setQuery}/>{list.resource.status==='ready'?<LessonList data={list.resource.data} labels={labels.resource.data}/>:list.resource.status==='error'?<ErrorState message={list.resource.message} retry={list.reload}/>:<LoadingState/>}</>}</section>;
}

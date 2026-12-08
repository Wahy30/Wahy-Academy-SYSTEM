import { useState, type FormEvent } from 'react';
import { ErrorState } from '../../../web/ui/components';
import type { Teacher } from '../../teachers/ui/client';
import { lessonActionBody } from './validation';
import type { Lesson, LessonAction } from './types';
import { LabelSelect } from '../../../web/ui/components';
export function SubstituteForm({lesson,teachers,busy,onSubmit,onCancel}:{lesson:Lesson;teachers:readonly Teacher[];busy:boolean;onSubmit:(a:LessonAction)=>void;onCancel:()=>void}){
  const [teacher,setTeacher]=useState(''),[invalid,setInvalid]=useState(false);
  const choices=teachers.filter(t=>t.active&&t.user_id!==null&&t.id!==lesson.teacher_id);
  function submit(e:FormEvent){e.preventDefault();const a:LessonAction={kind:'substitute',teacher_id:teacher};if(!choices.some(t=>t.id===teacher)||!lessonActionBody(lesson,a)){setInvalid(true);return;}setInvalid(false);onSubmit(a);}
  return <form noValidate className="lesson-action-form" onSubmit={submit}><h4>مدرس بديل للحصة دي فقط</h4><LabelSelect label="المدرس البديل" emptyLabel="اختار المدرس" value={teacher} disabled={busy} onChange={setTeacher} options={choices.map(t=>({key:t.id,label:t.name,dir:'auto' as const}))}/><p className="hint">النظام بيتأكد من نشاط الحساب وأوقات التدريس المتاحة وعدم التضارب.</p>{invalid&&<ErrorState message="اختار مدرس بديل متاح من القائمة."/>}<div className="screen-actions"><button type="submit" className="primary-action" disabled={busy}>تأكيد البديل</button><button type="button" disabled={busy} onClick={onCancel}>رجوع</button></div></form>;
}

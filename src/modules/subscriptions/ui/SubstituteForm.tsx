import { ActionButton, ErrorState, SearchSelect } from '../../../web/ui';
import { useState, type FormEvent } from 'react';
import { teacherBookable, teacherChoices, type Teacher } from '../../../shared/teacher-choice';
import { lessonActionBody } from './validation';
import type { Lesson, LessonAction } from './types';
export function SubstituteForm({lesson,teachers,busy,onSubmit,onCancel}:{lesson:Lesson;teachers:readonly Teacher[];busy:boolean;onSubmit:(a:LessonAction)=>void;onCancel:()=>void}){
  const [teacher,setTeacher]=useState(''),[invalid,setInvalid]=useState(false);
  // ٩ ديسمبر ٢٠٢٦: الكل بيظهر؛ اللي من غير حساب معطّل بسببه بدل ما يختفي (الفحص على الإرسال لسه شغال).
  const choices=teachers.filter(t=>t.active&&t.id!==lesson.teacher_id);
  function submit(e:FormEvent){e.preventDefault();const a:LessonAction={kind:'substitute',teacher_id:teacher};if(!choices.some(t=>t.id===teacher&&teacherBookable(t))||!lessonActionBody(lesson,a)){setInvalid(true);return;}setInvalid(false);onSubmit(a);}
  return <form noValidate className="lesson-action-form" onSubmit={submit}><h4>مدرس بديل للحصة دي فقط</h4><SearchSelect label="المدرس البديل" emptyLabel="اختار المدرس" value={teacher} disabled={busy} onChange={setTeacher} options={teacherChoices(choices)}/><p className="hint">النظام بيتأكد من نشاط الحساب وأوقات التدريس المتاحة وعدم التضارب.</p>{invalid&&<ErrorState message="اختار مدرس بديل متاح من القائمة."/>}<div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="primary-action" label={<>تأكيد البديل</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={onCancel} label={<>رجوع</>} /></div></form>;
}

import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { TextArea } from '../../../web/form';
import { useState, type FormEvent } from 'react';
import { ErrorState } from '../../../web/ui/components';
import { labelFor } from '../../../web/labels';
import { NOTE_MAX, PHONE_NOTE_MESSAGE, hasPhoneLike } from '../keys';
import { ATTENDANCE_STATUSES, lessonActionBody } from './validation';
import type { AttendanceStatus, Lesson, LessonAction, LessonLabels } from './types';
import { LabelSelect } from '../../../web/ui/components';
export function LessonNote({note,onChange,disabled}:{note:string;onChange:(s:string)=>void;disabled:boolean}){
  return <TextArea label="ملاحظة (اختياري)" value={note} maxLength={NOTE_MAX} disabled={disabled} reason={disabled ? 'الحقل متوقف لحد ما العملية تخلص.' : null} onChange={onChange} help={<>ممنوع كتابة أسماء أو أرقام تليفونات · {NOTE_MAX} حرف بحد أقصى</>} error={hasPhoneLike(note)?PHONE_NOTE_MESSAGE:null}/>;
}
export function AttendanceForm({lesson,labels,busy,onSubmit,onCancel}:{lesson:Lesson;labels:LessonLabels;busy:boolean;onSubmit:(a:LessonAction)=>void;onCancel:()=>void}){
  const [status,setStatus]=useState(''),[note,setNote]=useState(''),[invalid,setInvalid]=useState(false);
  function submit(e:FormEvent){e.preventDefault();const a:LessonAction={kind:'attendance',status:status as AttendanceStatus,note};if(!lessonActionBody(lesson,a)){setInvalid(true);return;}setInvalid(false);onSubmit(a);}
  return <form noValidate className="lesson-action-form" onSubmit={submit}><h4>تسجيل الحضور</h4><LabelSelect label="حالة الحضور" emptyLabel="اختار الحالة" value={status} disabled={busy} onChange={setStatus} options={ATTENDANCE_STATUSES.map(k=>({key:k,label:labelFor(labels.lesson_statuses,k)}))}/><LessonNote note={note} onChange={setNote} disabled={busy}/>{invalid&&<ErrorState message="راجع حالة الحضور والملاحظة."/>}<div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="primary-action" label={<>تأكيد الحضور</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={onCancel} label={<>رجوع</>} /></div></form>;
}

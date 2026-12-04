import { useState, type FormEvent } from 'react';
import { ErrorState } from '../../../web/components';
import { cairoInputToUtc, formatInstant } from '../../../web/format';
import { labelFor } from '../../../web/labels';
import type { Teacher } from '../../teachers/ui/client';
import { CHANGED_BY_PARTY_KEYS, type ChangedByParty } from '../keys';
import { lessonActionBody } from './validation';
import { LessonNote } from './AttendanceForm';
import type { Lesson, LessonAction, LessonLabels } from './types';
export function LessonChangeForm({kind,lesson,labels,teachers,busy,onSubmit,onCancel}:{kind:'cancel'|'reschedule';lesson:Lesson;labels:LessonLabels;teachers:readonly Teacher[];busy:boolean;onSubmit:(a:LessonAction)=>void;onCancel:()=>void}){
  const [party,setParty]=useState(''),[note,setNote]=useState(''),[at,setAt]=useState(''),[teacher,setTeacher]=useState(''),[invalid,setInvalid]=useState(false);
  const starts=cairoInputToUtc(at),choices=teachers.filter(t=>t.active&&t.user_id!==null&&t.id!==lesson.teacher_id);
  function submit(e:FormEvent){e.preventDefault();const common={changed_by_party:party as ChangedByParty,note};const a:LessonAction=kind==='cancel'?{kind,...common}:{kind,...common,starts_at:starts??'',...(teacher?{teacher_id:teacher}:{})};
    if(!lessonActionBody(lesson,a)||(kind==='reschedule'&&teacher&&!choices.some(t=>t.id===teacher))){setInvalid(true);return;}setInvalid(false);onSubmit(a);}
  return <form noValidate className="lesson-action-form" onSubmit={submit}><h4>{kind==='cancel'?'إلغاء الحصة':'تأجيل الحصة'}</h4><label>اللي غيّر الموعد<select value={party} disabled={busy} onChange={e=>setParty(e.target.value)}><option value="">اختار الطرف</option>{CHANGED_BY_PARTY_KEYS.map(k=><option key={k} value={k}>{labelFor(labels.changed_by_parties,k)}</option>)}</select></label>
    {kind==='reschedule'&&<><label>الموعد الجديد (القاهرة)<input type="datetime-local" step={60} value={at} disabled={busy} onChange={e=>setAt(e.target.value)}/></label><label>مدرس الموعد الجديد<select value={teacher} disabled={busy} onChange={e=>setTeacher(e.target.value)}><option value="">نفس المدرس الحالي</option>{choices.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>{starts&&<p className="hint">القاهرة: {formatInstant(starts)} · العميل: {lesson.client?formatInstant(starts,lesson.client.tz):'غير محدد'}</p>}<p className="hint">النظام بيراجع أوقات التدريس المتاحة والتضارب.</p></>}
    <LessonNote note={note} onChange={setNote} disabled={busy}/>{invalid&&<ErrorState message={kind==='reschedule'&&starts&&Date.parse(starts)<=Date.now()?'الموعد الجديد لازم يكون بعد دلوقتي. اختار تاريخ ووقت في المستقبل.':(kind==='cancel'?'راجع اللي غيّر الموعد والملاحظة.':'راجع اللي غيّر الموعد والموعد والملاحظة.')}/>}<div className="screen-actions"><button type="submit" className="primary-action" disabled={busy}>{kind==='cancel'?'تأكيد الإلغاء':'تأكيد التأجيل'}</button><button type="button" disabled={busy} onClick={onCancel}>رجوع</button></div></form>;
}

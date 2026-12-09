import { ActionButton, CairoDateTimeField, ErrorState, LabelSelect, SearchSelect } from '../../../web/ui';
import { useState, type FormEvent } from 'react';
import { cairoInputToUtc, formatInstant } from '../../../web/format';
import { labelFor } from '../../../web/labels';
import { teacherBookable, teacherChoices, type Teacher } from '../../../shared/teacher-choice';
import { CHANGED_BY_PARTY_KEYS, type ChangedByParty } from '../keys';
import { lessonActionBody } from './validation';
import { LessonNote } from './AttendanceForm';
import type { Lesson, LessonAction, LessonLabels } from './types';
export function LessonChangeForm({kind,lesson,labels,teachers,busy,onSubmit,onCancel}:{kind:'cancel'|'reschedule';lesson:Lesson;labels:LessonLabels;teachers:readonly Teacher[];busy:boolean;onSubmit:(a:LessonAction)=>void;onCancel:()=>void}){
  const [party,setParty]=useState(''),[note,setNote]=useState(''),[at,setAt]=useState(''),[teacher,setTeacher]=useState(''),[invalid,setInvalid]=useState(false);
  // ٩ ديسمبر ٢٠٢٦: الكل بيظهر؛ اللي من غير حساب معطّل بسببه بدل ما يختفي (الفحص على الإرسال لسه شغال).
  const starts=cairoInputToUtc(at),choices=teachers.filter(t=>t.active&&t.id!==lesson.teacher_id);
  function submit(e:FormEvent){e.preventDefault();const common={changed_by_party:party as ChangedByParty,note};const a:LessonAction=kind==='cancel'?{kind,...common}:{kind,...common,starts_at:starts??'',...(teacher?{teacher_id:teacher}:{})};
    if(!lessonActionBody(lesson,a)||(kind==='reschedule'&&teacher&&!choices.some(t=>t.id===teacher&&teacherBookable(t)))){setInvalid(true);return;}setInvalid(false);onSubmit(a);}
  return <form noValidate className="lesson-action-form" onSubmit={submit}><h4>{kind==='cancel'?'إلغاء الحصة':'تأجيل الحصة'}</h4><LabelSelect label="اللي غيّر الموعد" emptyLabel="اختار الطرف" value={party} disabled={busy} onChange={setParty} options={CHANGED_BY_PARTY_KEYS.map(k=>({key:k,label:labelFor(labels.changed_by_parties,k)}))}/>
    {kind==='reschedule'&&<><CairoDateTimeField label="الموعد الجديد (القاهرة)" value={at} disabled={busy} onChange={setAt}/><SearchSelect label="مدرس الموعد الجديد" emptyLabel="نفس المدرس الحالي" noResultsLabel="مفيش مدرس قريب من الاسم ده." value={teacher} disabled={busy} onChange={setTeacher} options={teacherChoices(choices)}/>{starts&&<p className="hint">القاهرة: {formatInstant(starts)} · العميل: {lesson.client?formatInstant(starts,lesson.client.tz):'غير محدد'}</p>}<p className="hint">النظام بيراجع أوقات التدريس المتاحة والتضارب.</p></>}
    <LessonNote note={note} onChange={setNote} disabled={busy}/>{invalid&&<ErrorState message={kind==='reschedule'&&starts&&Date.parse(starts)<=Date.now()?'الموعد الجديد لازم يكون بعد دلوقتي. اختار تاريخ ووقت في المستقبل.':(kind==='cancel'?'راجع اللي غيّر الموعد والملاحظة.':'راجع اللي غيّر الموعد والموعد والملاحظة.')}/>}<div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="primary-action" label={<>{kind==='cancel'?'تأكيد الإلغاء':'تأكيد التأجيل'}</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={onCancel} label={<>رجوع</>} /></div></form>;
}

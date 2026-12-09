import { ActionButton, DateField, ErrorState, LoadingState, SearchSelect } from '../../../web/ui';
import { useEffect, useMemo, useState } from 'react';
import type { Me } from '../../../web/api';
import { cairoInputToUtc, formatInstant } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { teacherChoices, type Teacher } from '../../../shared/teacher-choice';
import { canLoadConflictTeachers, canResolveConflict, conflictSubscription, conflictTeachers } from './client';
import { useValidatedForm, type FieldSpec } from '../../../web/form';
import { NOTE_MAX } from '../keys';
import { conflictRequest } from './validation';
import { LifecycleNote } from './PauseForm';
import type { ConflictAction, ConflictSubscription, LessonConflict } from './types';
export type ResolutionKind=ConflictAction['action'];
export const resolutionActions=[['makeup','حصة تعويض'],['regenerate','إعادة توليد الحصة'],['dismiss','تجاهل التضارب']] as const;
export function ConflictResolutionForm({me,conflict:c,kind,locked,busy,onSubmit,onCancel,onDirtyChange}:{me:Me;conflict:LessonConflict;kind:ResolutionKind;locked:boolean;busy?:boolean;onSubmit:(a:ConflictAction,sub?:ConflictSubscription,teachers?:readonly Teacher[])=>void;onCancel:()=>void;onDirtyChange?:(dirty:boolean)=>void}){
  const [at,setAt]=useState(''),[teacherId,setTeacher]=useState(''),[note,setNote]=useState('');
  // الملاحظة خانة نص حر واحدة في السيستم: العدّاد ومنع أرقام التليفونات من العقد (٩ ديسمبر ٢٠٢٦)،
  // مش نص مكتوب هنا. الفورم ده لسه بيحسب أهليته بنفسه (`conflictRequest`)، والخانة بتاخد نصها بس من العقد.
  const noteSpec=useMemo<readonly FieldSpec<{note:string}>[]>(()=>[{ name: 'note', label: 'ملاحظة (اختياري)', note: { maxLength: NOTE_MAX } }],[]);
  const noteForm=useValidatedForm(noteSpec,{note},()=>{});
  // 8 ديسمبر 2026: الفورم بيقول للشاشة لو فيه تعديل مش محفوظ، عشان الرجوع يسأل قبل ما يضيّعه.
  useEffect(()=>{onDirtyChange?.(at!==''||teacherId!==''||note!=='');},[at,teacherId,note,onDirtyChange]);
  const allowed=canResolveConflict(me,c),needSub=kind==='makeup'||kind==='regenerate',loadTeachers=kind==='makeup'&&canLoadConflictTeachers(me,c);
  const sub=useResource(allowed&&needSub?c.subscription_id:null,s=>conflictSubscription(me,c,s));
  const teachers=useResource(allowed&&loadTeachers?c.id:null,s=>conflictTeachers(me,c,s));
  const context=sub.resource.status==='ready'?sub.resource.data:undefined,choices=teachers.resource.status==='ready'?teachers.resource.data:[];
  const starts=cairoInputToUtc(at);
  const action:ConflictAction=kind==='dismiss'?{action:kind,note}:kind==='regenerate'?{action:kind}:{action:kind,starts_at:starts??'',...(teacherId?{teacher_id:teacherId}:{})};
  const valid=allowed&&!!conflictRequest(c,action,context,choices)&&(!teacherId||loadTeachers&&teachers.resource.status==='ready');
  if(!allowed)return null;
  return <form noValidate className="conflict-resolution-form" onSubmit={e=>{e.preventDefault();if(locked||!allowed||!conflictRequest(c,action,context,choices)||teacherId&&(!loadTeachers||teachers.resource.status!=='ready'))return;onSubmit(action,context,choices);setNote('');}}>
    <h4>{resolutionActions.find(([k])=>k===kind)?.[1]}</h4>
    {needSub&&(sub.resource.status==='error'?<ErrorState code={sub.resource.code} read network={sub.resource.network} retry={sub.reload}/>:sub.resource.status!=='ready'?<LoadingState/>:context?.status!=='active'?<ErrorState message="الاشتراك مش نشط، راجع حالته."/>:<p className="hint">مدرس الاشتراك الحالي: <span dir="ltr" className="named-id" title={context.teacher_id}>{context.teacher_id}</span></p>)}
    {kind==='makeup'&&<><label>موعد التعويض (القاهرة)<DateField bare withTime label="موعد التعويض (القاهرة)" value={at} disabled={locked} onChange={setAt} /></label>{starts&&<p className="hint">القاهرة: {formatInstant(starts)}</p>}
    {loadTeachers&&(teachers.resource.status==='error'?<ErrorState code={teachers.resource.code} read network={teachers.resource.network} retry={teachers.reload}/>:teachers.resource.status==='ready'?<SearchSelect label="مدرس التعويض (اختياري)" emptyLabel="مدرس الاشتراك الحالي" value={teacherId} disabled={locked} onChange={setTeacher} options={teacherChoices(choices)}/>:<LoadingState/>)}<p className="hint">النظام بيتحقق من أوقات التدريس المتاحة والتضارب.</p></>}
    {kind==='regenerate'&&<p className="hint">إعادة التوليد في نفس الموعد الأصلي باستخدام مدرس الاشتراك الحالي. لازم الموعد يكون في المستقبل.</p>}
    {kind==='dismiss'&&<><p className="hint">إغلاق التضارب من غير إنشاء حصة.</p><LifecycleNote binding={noteForm.field('note')} value={note} disabled={locked} onChange={setNote}/></>}
    <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(locked||!valid) }} type="submit" className="primary-action" label={<>تأكيد الحل</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy??locked) }} onClick={onCancel} label={<>رجوع للتضارب</>} /></div></form>;
}

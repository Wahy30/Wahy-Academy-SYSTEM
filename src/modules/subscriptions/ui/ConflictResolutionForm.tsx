import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useEffect, useState } from 'react';
import type { Me } from '../../../web/api';
import { DateField, ErrorState, LoadingState } from '../../../web/ui/components';
import { cairoInputToUtc, formatInstant } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import type { Teacher } from '../../teachers/ui/client';
import { canLoadConflictTeachers, canResolveConflict, conflictSubscription, conflictTeachers } from './client';
import { conflictRequest } from './validation';
import { LifecycleNote } from './PauseForm';
import type { ConflictAction, ConflictSubscription, LessonConflict } from './types';
import { LabelSelect } from '../../../web/ui/components';
export type ResolutionKind=ConflictAction['action'];
export const resolutionActions=[['makeup','حصة تعويض'],['regenerate','إعادة توليد الحصة'],['dismiss','تجاهل التضارب']] as const;
export function ConflictResolutionForm({me,conflict:c,kind,locked,onSubmit,onCancel,onDirtyChange}:{me:Me;conflict:LessonConflict;kind:ResolutionKind;locked:boolean;onSubmit:(a:ConflictAction,sub?:ConflictSubscription,teachers?:readonly Teacher[])=>void;onCancel:()=>void;onDirtyChange?:(dirty:boolean)=>void}){
  const [at,setAt]=useState(''),[teacherId,setTeacher]=useState(''),[note,setNote]=useState('');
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
    {loadTeachers&&(teachers.resource.status==='error'?<ErrorState code={teachers.resource.code} read network={teachers.resource.network} retry={teachers.reload}/>:teachers.resource.status==='ready'?<LabelSelect label="مدرس التعويض (اختياري)" emptyLabel="مدرس الاشتراك الحالي" value={teacherId} disabled={locked} onChange={setTeacher} options={choices.map(t=>({key:t.id,label:t.name}))}/>:<LoadingState/>)}<p className="hint">النظام بيتحقق من أوقات التدريس المتاحة والتضارب.</p></>}
    {kind==='regenerate'&&<p className="hint">إعادة التوليد في نفس الموعد الأصلي باستخدام مدرس الاشتراك الحالي. لازم الموعد يكون في المستقبل.</p>}
    {kind==='dismiss'&&<><p className="hint">إغلاق التضارب من غير إنشاء حصة.</p><LifecycleNote value={note} disabled={locked} onChange={setNote}/></>}
    <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(locked||!valid) }} type="submit" className="primary-action" label={<>تأكيد الحل</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(locked) }} onClick={onCancel} label={<>رجوع للتضارب</>} /></div></form>;
}

import { ActionButton, ErrorState, LoadingState, SearchSelect } from '../../../web/ui';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { labelFor } from '../../../web/labels';
import { teacherChoices, type Teacher } from '../../../shared/teacher-choice';
import { canLifecycle, canLoadRereserve, canOverrideCapacity, rereserveCapacity, rereserveTeachers } from './client';
import { heldCanResume, lifecycleRequest } from './validation';
import { ScheduleEditor } from './ScheduleEditor';
import { CapacityOverride, CapacityWarning } from './CapacityWarning';
import type { BookingSlot, LifecycleAction, Subscription, SubscriptionLabels } from './types';
export function ResumeForm({me,subscription:s,labels,locked,busy,onSubmit,onCancel}:{me:Me;subscription:Subscription;labels:SubscriptionLabels;locked:boolean;busy?:boolean;onSubmit:(a:LifecycleAction,t?:Teacher)=>void;onCancel:()=>void}){
  if(canLifecycle(me,s,'resume'))return <form noValidate className="subscription-lifecycle-form" onSubmit={e=>{e.preventDefault();if(!locked&&heldCanResume(s))onSubmit({kind:'resume'});}}>
    <p className="hint">الرجوع لنفس الاشتراك والجدول. النظام بيتحقق من الحصص وأوقات التدريس المتاحة.</p>{!heldCanResume(s)&&<ErrorState message="حجز المكان محتاج تحديث من النظام قبل الرجوع."/>}
    <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(locked||!heldCanResume(s)) }} type="submit" className="primary-action" label={<>تأكيد الرجوع</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy??locked) }} onClick={onCancel} label={<>رجوع</>} /></div></form>;
  if(!canLifecycle(me,s,'rereserve'))return null;
  return <ReleasedForm me={me} subscription={s} labels={labels} locked={locked} busy={busy} onSubmit={onSubmit} onCancel={onCancel}/>;
}
function ReleasedForm({me,subscription:s,labels,locked,busy,onSubmit,onCancel}:{me:Me;subscription:Subscription;labels:SubscriptionLabels;locked:boolean;busy?:boolean;onSubmit:(a:LifecycleAction,t?:Teacher)=>void;onCancel:()=>void}){
  const [reasonNote,setReasonNote]=useState(''),[teacherId,setTeacher]=useState(s.teacher_id),[tz,setTz]=useState(s.schedule_tz),[slots,setSlots]=useState<BookingSlot[]>(()=>s.schedules.map(x=>({weekday:x.weekday,start_local:x.start_local}))),[reason,setReason]=useState('');
  const allowed=canLoadRereserve(me,s);
  const teachers=useResource(allowed?'rereserve-teachers':null,signal=>rereserveTeachers(me,s,signal));
  const teacher=teachers.resource.status==='ready'?teachers.resource.data.find(t=>t.id===teacherId):undefined;
  const cap=useResource(allowed&&teacher?teacher.id:null,signal=>rereserveCapacity(me,s,teacher!.id,signal));
  const action:LifecycleAction={kind:'rereserve',teacher_id:teacherId,tz,schedules:slots,override_reason:reason,...(reason?{override_note:reasonNote}:{})};
  const valid=!!lifecycleRequest(s,action,canOverrideCapacity(me),teacher);
  if(!allowed)return <><ErrorState message="حسابك ملوش صلاحية قراءة المدرسين فمش هتقدر تختار مدرس. كلّم المالك."/><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy??locked) }} onClick={onCancel} label={<>رجوع</>} /></>;
  return <form noValidate className="subscription-lifecycle-form" onSubmit={e=>{e.preventDefault();if(locked||!allowed||cap.resource.status!=='ready'||!teacher||!lifecycleRequest(s,action,canOverrideCapacity(me),teacher))return;onSubmit(action,teacher);}}>
    <p className="hint">المكان اتحرر. إعادة الحجز هتنشئ اشتراك جديد مرتبط بالقديم بنفس الباقة، بعد فحص النظام للمواعيد والسعة.</p>
    <p>الباقة: {s.package?labelFor(labels.packages,s.package.key):'مش متاح'}</p>
    {teachers.resource.status==='error'?<ErrorState code={teachers.resource.code} read network={teachers.resource.network} retry={teachers.reload}/>:teachers.resource.status!=='ready'?<LoadingState/>:<SearchSelect label="المدرس" emptyLabel="اختار المدرس" value={teacherId} disabled={locked} onChange={v=>{setTeacher(v);setReason('');}} options={teacherChoices(teachers.resource.data)}/>}
    <ScheduleEditor slots={slots} count={s.package?.lessons_per_week??0} tz={tz} disabled={locked} onChange={setSlots} onZone={setTz}/>
    {cap.resource.status==='ready'?<CapacityWarning capacity={cap.resource.data}/>:cap.resource.status==='error'?<ErrorState code={cap.resource.code} read network={cap.resource.network} retry={cap.reload}/>:teacher?<LoadingState/>:null}
    <CapacityOverride me={me} binding={{id:'resume-override',required:cap.resource.status==='ready'&&cap.resource.data.at_limit,message:undefined}} noteBinding={cap.resource.status==='ready'&&cap.resource.data.at_limit?{id:'resume-override-note',required:true,message:undefined}:undefined} value={reason} note={reasonNote} disabled={locked} onChange={setReason} onNote={setReasonNote}/>
    <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(locked||!valid||cap.resource.status!=='ready') }} type="submit" className="primary-action" label={<>تأكيد إعادة الحجز</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy??locked) }} onClick={onCancel} label={<>رجوع</>} /></div></form>;
}

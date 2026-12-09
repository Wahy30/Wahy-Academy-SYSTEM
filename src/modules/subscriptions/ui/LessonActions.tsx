import { Panel, ActionButton, ErrorState, LoadingState } from '../../../web/ui';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { useEffect, useState } from 'react';
import type { Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import type { Teacher } from '../../../shared/teacher-choice';
import { canLessonAction, listActionTeachers } from './client';
import { AttendanceForm } from './AttendanceForm';
import { SubstituteForm } from './SubstituteForm';
import { LessonChangeForm } from './LessonChangeForm';
import type { Lesson, LessonAction, LessonLabels } from './types';
const options=[['attendance','تسجيل الحضور'],['substitute','مدرس بديل'],['cancel','إلغاء الحصة'],['reschedule','تأجيل الحصة']] as const;
export function LessonActions({me,lesson,own,labels,busy,submitDisabled,onSubmit,message}:{me:Me;lesson:Lesson;own:Teacher|null;labels:LessonLabels;busy:boolean;submitDisabled?:boolean;onSubmit:(a:LessonAction)=>void|boolean|Promise<boolean|void>;message?:string|null}){
  const [open,setOpen]=useState<LessonAction['kind']|null>(null);
  // رسالة الفشل بتخص الفورم اللي اتبعت منه: أول ما الفورم يتغيّر بتختفي، وترجع تظهر لو وصلت رسالة جديدة.
  const [messageHidden,setMessageHidden]=useState(false);
  useEffect(()=>{if(message)setMessageHidden(false);},[message]);
  const choices=options.filter(([k])=>canLessonAction(me,lesson,own,k));
  const active=open&&choices.some(([k])=>k===open)?open:null;
  const needsTeachers=active==='substitute'||active==='reschedule';
  // قايمة المدرسين بتفضل محمّلة طول ما الفورم مفتوح — لو رجعت idle أثناء الحفظ الفورم كان بيتفكّ وتضيع حقوله.
  const teachers=useResource(needsTeachers&&permissionScope(me,'teachers.read')==='all'?'action-teachers':null,s=>listActionTeachers(me,s));
  const submit=(a:LessonAction)=>{if(a.kind!==active||!canLessonAction(me,lesson,own,a.kind))return;void (async()=>{const r=await onSubmit(a);if(r!==false)setOpen(null);})();};
  if(!choices.length)return null;
  const available=teachers.resource.status==='ready'?teachers.resource.data:[];
  // النموذج بيتقفل لو فيه طلب شغّال أو لو الإرسال ممنوع دلوقتي (uncertain/complete) — مش لما الطلب مرفوض.
  const blocked=busy||!!submitDisabled;
  const props={lesson,busy:blocked,onSubmit:submit,onCancel:()=>setOpen(null)};
  return <Panel><h3>إجراءات الحصة</h3><div className="screen-actions">{choices.map(([k,label])=><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(blocked||!!active) }} key={k} {...reasonAttrs(active?'فيه إجراء مفتوح تحت؛ اقفله الأول عشان تفتح إجراء تاني.':null,'lesson-action-reason')} onClick={()=>{if(k!==active)setMessageHidden(true);setOpen(k);}} label={<>{label}</>} />)}</div>
    {active&&<DisabledReason id="lesson-action-reason">فيه إجراء مفتوح تحت؛ اقفله الأول عشان تفتح إجراء تاني.</DisabledReason>}
    {active==='attendance'&&<AttendanceForm {...props} labels={labels}/>}
    {active==='cancel'&&<LessonChangeForm {...props} kind="cancel" labels={labels} teachers={[]}/>}
    {needsTeachers&&(permissionScope(me,'teachers.read')!=='all'?active==='reschedule'?<LessonChangeForm {...props} kind="reschedule" labels={labels} teachers={[]}/>:<><ErrorState message="صلاحية قراءة المدرسين مش متاحة."/><ActionButton shape="legacy" reasonVisible={false} onClick={()=>setOpen(null)} label={<>رجوع</>} /></>:teachers.resource.status==='error'?<><ErrorState code={teachers.resource.code} read network={teachers.resource.network} retry={teachers.reload}/><ActionButton shape="legacy" reasonVisible={false} onClick={()=>setOpen(null)} label={<>رجوع</>} /></>:teachers.resource.status!=='ready'?<LoadingState/>:active==='substitute'?<SubstituteForm {...props} teachers={available}/>:<LessonChangeForm {...props} kind="reschedule" labels={labels} teachers={available}/>)}
    {active&&message&&!messageHidden&&<ErrorState message={message}/>}
  </Panel>;
}

import { TextArea } from '../../../web/form';
import { FieldGroup } from '../../../web/ui';
import { useState } from 'react';
import { ConfirmDialog, LabelSelect, ErrorState } from '../../../web/ui';
import type { Teacher, TeacherLabels } from './client';
import { suspendBody } from './validation';
export function SuspendTeacherDialog({teacher,labels,busy,onCancel,onSuspend}:{teacher:Teacher;labels:TeacherLabels;busy:boolean;onCancel:()=>void;onSuspend:(reason:string,note:string)=>void}){
  const [reason,setReason]=useState(''),[note,setNote]=useState(''),[invalid,setInvalid]=useState(false);
  return <ConfirmDialog title="تعليق طوارئ للمدرس" busy={busy} confirmLabel="تأكيد تعليق الطوارئ" onCancel={onCancel} onConfirm={()=>{if(busy)return;if(!suspendBody(reason,note,teacher)){setInvalid(true);return;}onSuspend(reason,note);}}>
    <p>الإجراء بيوقف دخول المدرس والحجز الجديد فورًا. الحجوزات الحالية بتفضل موجودة لإعادة توزيعها. الجلسات القديمة مش بترجع بعد التفعيل.</p>
    <FieldGroup disabled={busy}><LabelSelect label="سبب التعليق" value={reason} options={labels.teacher_suspend_reasons} onChange={setReason} required/><TextArea label="ملاحظة السبب" required minLength={5} maxLength={300} value={note} onChange={setNote}/><p className="hint">اكتب سبب الإجراء بس، من غير بيانات شخصية أو أرقام تليفونات.</p></FieldGroup>
    {invalid&&<ErrorState message="اختار السبب واكتب ملاحظة من 5 إلى 300 حرف."/>}
  </ConfirmDialog>;
}

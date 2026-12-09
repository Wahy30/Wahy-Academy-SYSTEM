import { ActionButton, DateField } from '../../../web/ui';
import { FormErrorSummary, TextArea, useValidatedForm, type FieldBinding } from '../../../web/form';
import { useState } from 'react';
import { CAIRO_TZ, addDays, localDate } from '../../../shared/time';
import { LOCKED_REASON, blankPause, pauseFields, type PauseDraft } from './lifecycle-fields';
import type { LifecycleAction } from './types';

/**
 * ملاحظة الإيقاف (مؤقت/نهائي): نفس الخانة في الشاشتين. النص والعدّاد ومنع أرقام التليفونات كلهم من
 * العقد (`note` في الوصف) — الشاشة مابتعرفش نص، ومابتعرضش تحذير من حاجة مش ممنوعة.
 */
export function LifecycleNote({binding,value,disabled,onChange}:{binding:FieldBinding;value:string;disabled:boolean;onChange:(v:string)=>void}){
  return <TextArea label="ملاحظة (اختياري)" {...binding} value={value} disabled={disabled} reason={disabled ? 'الحقل متوقف لحد ما العملية تخلص.' : null} onChange={onChange}/>;
}

export function PauseForm({locked,busy,onSubmit,onCancel}:{locked:boolean;busy?:boolean;onSubmit:(a:LifecycleAction)=>void;onCancel:()=>void}){
  const [draft,setDraft]=useState<PauseDraft>(blankPause);
  const today=localDate(new Date(),CAIRO_TZ);
  const update=<K extends keyof PauseDraft,>(key:K,value:PauseDraft[K])=>setDraft(d=>({...d,[key]:value}));
  // الزرار شغّال والتحقق بيحصل عند الضغط (`form.onSubmit`): كل الناقص بيظهر مرة واحدة، والملخص فوق،
  // والفوكس بيروح لأول خانة. القفل الوحيد هو `locked` (اشتراك مقفول أو عملية شغالة).
  const form=useValidatedForm(pauseFields(),draft,values=>{
    onSubmit({kind:'pause',return_date:values.return_date,note:values.note,...(values.hold_until?{hold_until:values.hold_until}:{})});
    setDraft(d=>({...d,note:''}));
  });
  return <form noValidate className="subscription-lifecycle-form" onSubmit={form.onSubmit}>
    <FormErrorSummary {...form.summary}/>
    <p className="hint">تاريخ الرجوع إجباري. مدة حجز المكان حسب الاتفاق مع الأسرة: لو سبتها فاضية بتمشي على المدة الافتراضية من الإعدادات. بعد تحرير المكان لازم حجز جديد.</p>
    <DateField label="تاريخ الرجوع (القاهرة)" {...form.field('return_date')} min={addDays(today,1)} max={addDays(today,366)} value={draft.return_date} disabled={locked} onChange={v=>update('return_date',v)}/>
    <DateField label="المكان محجوز لحد (حسب الاتفاق، اختياري)" {...form.field('hold_until')} min={addDays(today,2)} max={addDays(today,366)} value={draft.hold_until} disabled={locked} onChange={v=>update('hold_until',v)}/><span className="hint">هيطلع تنبيه للمسؤول قبل الرجوع بكام يوم عشان يفكّر الأسرة.</span>
    <LifecycleNote binding={form.field('note')} value={draft.note} disabled={locked} onChange={v=>update('note',v)}/>
    <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !locked, reason: LOCKED_REASON }} type="submit" className="primary-action" label={<>تأكيد الإيقاف المؤقت</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy??locked) }} onClick={onCancel} label={<>رجوع</>} /></div></form>;
}

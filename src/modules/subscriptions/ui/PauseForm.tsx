import { ActionButton, DateField } from '../../../web/ui';
import { FormErrorSummary, TextArea, useValidatedForm, type FieldBinding } from '../../../web/form';
import { useState } from 'react';
import { CAIRO_TZ, addDays, localDate } from '../../../shared/time';
import { NOTE_MAX } from '../keys';
import type { LifecycleAction } from './types';
import { PAUSE_MAX_DAYS, PAUSE_SEAT_MIN_DAYS, pauseFields, type PauseDraft } from './pause-fields';
export function LifecycleNote({value,disabled,onChange,field}:{value:string;disabled:boolean;onChange:(v:string)=>void;field?:FieldBinding}){
  return <TextArea label="ملاحظة (اختياري)" value={value} maxLength={NOTE_MAX} disabled={disabled} reason={disabled ? 'الحقل متوقف لحد ما العملية تخلص.' : null} onChange={onChange} help={<>ممنوع كتابة أسماء أو أرقام تليفونات · {value.length} / {NOTE_MAX}</>} {...(field?{id:field.id,error:field.error,invalid:field.invalid}:{})}/>;
}
export function PauseForm({locked,busy,onSubmit,onCancel}:{locked:boolean;busy?:boolean;onSubmit:(a:LifecycleAction)=>void;onCancel:()=>void}){
  const [date,setDate]=useState(''),[hold,setHold]=useState(''),[note,setNote]=useState('');
  const today=localDate(new Date(),CAIRO_TZ);
  // الخانات موصوفة في `pause-fields.ts`؛ الشاشة بتربط وتبعت بس.
  const form=useValidatedForm<PauseDraft>(pauseFields(today),{return_date:date,hold_until:hold,note},(v)=>{onSubmit({kind:'pause',return_date:v.return_date,note:v.note,...(v.hold_until?{hold_until:v.hold_until}:{})});setNote('');});
  const ret=form.field('return_date'),seat=form.field('hold_until');
  return <form noValidate className="subscription-lifecycle-form" onSubmit={form.onSubmit}>
    <p className="hint">تاريخ الرجوع إجباري. مدة حجز المكان حسب الاتفاق مع الأسرة: لو سبتها فاضية بتمشي على المدة الافتراضية من الإعدادات. بعد تحرير المكان لازم حجز جديد.</p>
    <FormErrorSummary {...form.summary} />
    <DateField label="تاريخ الرجوع (القاهرة)" min={addDays(today,1)} max={addDays(today,PAUSE_MAX_DAYS)} value={date} disabled={locked} onChange={setDate} required id={ret.id} error={ret.error} invalid={ret.invalid}/>
    <DateField label="المكان محجوز لحد (حسب الاتفاق، اختياري)" min={addDays(today,PAUSE_SEAT_MIN_DAYS)} max={addDays(today,PAUSE_MAX_DAYS)} value={hold} disabled={locked} onChange={setHold} id={seat.id} error={seat.error} invalid={seat.invalid}/><span className="hint">هيطلع تنبيه للمسؤول قبل الرجوع بكام يوم عشان يفكّر الأسرة.</span>
    <LifecycleNote value={note} disabled={locked} onChange={setNote} field={form.field('note')}/><div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(locked) }} type="submit" className="primary-action" label={<>تأكيد الإيقاف المؤقت</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy??locked) }} onClick={onCancel} label={<>رجوع</>} /></div></form>;
}

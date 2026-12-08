import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { TextArea } from '../../../web/form';
import { useState } from 'react';
import { CAIRO_TZ, addDays, localDate } from '../../../shared/time';
import { NOTE_MAX } from '../keys';
import { DateField } from '../../../web/ui/components';
import { validHoldUntil, validNote, validReturnDate } from './validation';
import type { LifecycleAction } from './types';
export function LifecycleNote({value,disabled,onChange}:{value:string;disabled:boolean;onChange:(v:string)=>void}){
  return <TextArea label="ملاحظة (اختياري)" value={value} maxLength={NOTE_MAX} disabled={disabled} reason={disabled ? 'الحقل متوقف لحد ما العملية تخلص.' : null} onChange={onChange} help={<>ممنوع كتابة أسماء أو أرقام تليفونات · {value.length} / {NOTE_MAX}</>}/>;
}
export function PauseForm({locked,onSubmit,onCancel}:{locked:boolean;onSubmit:(a:LifecycleAction)=>void;onCancel:()=>void}){
  const [date,setDate]=useState(''),[hold,setHold]=useState(''),[note,setNote]=useState('');
  const today=localDate(new Date(),CAIRO_TZ),holdOk=hold===''||validHoldUntil(hold),valid=validReturnDate(date)&&validNote(note)&&holdOk;
  return <form noValidate className="subscription-lifecycle-form" onSubmit={e=>{e.preventDefault();if(locked||!valid)return;onSubmit({kind:'pause',return_date:date,note,...(hold?{hold_until:hold}:{})});setNote('');}}>
    <p className="hint">تاريخ الرجوع إجباري. مدة حجز المكان حسب الاتفاق مع الأسرة: لو سبتها فاضية بتمشي على المدة الافتراضية من الإعدادات. بعد تحرير المكان لازم حجز جديد.</p>
    <DateField label="تاريخ الرجوع (القاهرة)" min={addDays(today,1)} max={addDays(today,366)} value={date} disabled={locked} onChange={setDate} required/>
    <DateField label="المكان محجوز لحد (حسب الاتفاق، اختياري)" min={addDays(today,2)} max={addDays(today,366)} value={hold} disabled={locked} onChange={setHold} invalid={!holdOk}/><span className="hint">هيطلع تنبيه للمسؤول قبل الرجوع بكام يوم عشان يفكّر الأسرة.</span>
    <LifecycleNote value={note} disabled={locked} onChange={setNote}/><div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(locked||!valid) }} type="submit" className="primary-action" label={<>تأكيد الإيقاف المؤقت</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(locked) }} onClick={onCancel} label={<>رجوع</>} /></div></form>;
}

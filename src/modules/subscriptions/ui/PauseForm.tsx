import { useState } from 'react';
import { CAIRO_TZ, addDays, localDate } from '../../../shared/time';
import { NOTE_MAX } from '../keys';
import { validNote, validReturnDate } from './validation';
import type { LifecycleAction } from './types';
export function LifecycleNote({value,disabled,onChange}:{value:string;disabled:boolean;onChange:(v:string)=>void}){
  return <label>ملاحظة (اختياري)<textarea value={value} maxLength={NOTE_MAX} disabled={disabled} onChange={e=>onChange(e.target.value)}/><span className="hint">ممنوع كتابة أسماء أو أرقام تليفونات</span><span className="hint">{value.length} / {NOTE_MAX}</span></label>;
}
export function PauseForm({locked,onSubmit,onCancel}:{locked:boolean;onSubmit:(a:LifecycleAction)=>void;onCancel:()=>void}){
  const [date,setDate]=useState(''),[note,setNote]=useState('');
  const today=localDate(new Date(),CAIRO_TZ),valid=validReturnDate(date)&&validNote(note);
  return <form className="subscription-lifecycle-form" onSubmit={e=>{e.preventDefault();if(locked||!validReturnDate(date)||!validNote(note))return;onSubmit({kind:'pause',return_date:date,note});setNote('');}}>
    <p className="hint">تاريخ الرجوع إجباري. السيرفر بيحدد مدة حجز المكان وتاريخ التنبيه حسب الإعدادات. بعد تحرير المكان لازم حجز جديد.</p>
    <label>تاريخ الرجوع (القاهرة)<input type="date" min={addDays(today,1)} max={addDays(today,366)} value={date} disabled={locked} onChange={e=>setDate(e.target.value)} required/></label>
    <LifecycleNote value={note} disabled={locked} onChange={setNote}/><div className="screen-actions"><button type="submit" className="primary-action" disabled={locked||!valid}>تأكيد الإيقاف المؤقت</button><button type="button" disabled={locked} onClick={onCancel}>رجوع</button></div></form>;
}

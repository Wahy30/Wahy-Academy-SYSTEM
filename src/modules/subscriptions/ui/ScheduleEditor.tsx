import type { BookingSlot } from './types';
const days=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
export function ScheduleEditor({slots,count,tz,disabled,onChange,onZone}:{slots:readonly BookingSlot[];count:number;tz:string;disabled:boolean;onChange:(s:BookingSlot[])=>void;onZone:(tz:string)=>void}){
  function update(i:number,patch:Partial<BookingSlot>){onChange(slots.map((s,j)=>i===j?{...s,...patch}:s));}
  return <fieldset disabled={disabled}><legend>الجدول الأسبوعي</legend><label>المنطقة الزمنية (IANA)<input dir="ltr" value={tz} placeholder="Africa/Cairo" onChange={e=>onZone(e.target.value)}/></label><p className="hint">المواعيد بالتوقيت المحلي للمنطقة المختارة، والسيرفر بيتأكد من أوقات التدريس المتاحة والتضارب والتوقيت الصيفي. المطلوب {count} مواعيد.</p>
    {slots.map((s,i)=><div className="booking-slot" key={i}><label>اليوم {i+1}<select value={s.weekday} onChange={e=>update(i,{weekday:Number(e.target.value)})}><option value={-1}>اختار اليوم</option>{days.map((d,j)=><option key={d} value={j}>{d}</option>)}</select></label><label>وقت البداية<input type="time" step={60} value={s.start_local} onChange={e=>update(i,{start_local:e.target.value})}/></label><button type="button" onClick={()=>onChange(slots.filter((_,j)=>j!==i))}>حذف الموعد</button></div>)}
    <button type="button" disabled={slots.length>=count} onClick={()=>onChange([...slots,{weekday:-1,start_local:''}])}>إضافة موعد</button></fieldset>;
}

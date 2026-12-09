import { ActionButton, WeekdaySelect, LocalStartTimeField, FormSection } from '../../../web/ui';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import type { BookingSlot } from './types';
import { lessonsText } from './validation';
import { TextField } from '../../../web/form';
export function ScheduleEditor({slots,count,tz,disabled,onChange,onZone,hasPackage=true}:{hasPackage?:boolean;slots:readonly BookingSlot[];count:number;tz:string;disabled:boolean;onChange:(s:BookingSlot[])=>void;onZone:(tz:string)=>void}){
  function update(i:number,patch:Partial<BookingSlot>){onChange(slots.map((s,j)=>i===j?{...s,...patch}:s));}
  const addReason = count > 0 ? `وصلت للحد الأسبوعي للباقة: ${lessonsText(count)}. احذف موعد لو عايز تضيف موعد تاني، أو كلّم الإدارة تغيّر الباقة.` : (hasPackage?'الباقة دي مش محددة الحصص، فمش بنضيف مواعيد. اختار باقة تانية.':'اختار الباقة الأول.');
  return <FormSection disabled={disabled} legend="الجدول الأسبوعي"><TextField label="المنطقة الزمنية" dir="ltr" value={tz} placeholder="Africa/Cairo" disabled={disabled} reason={disabled?'الجدول مقفول، فمينفعش تعدّل المنطقة الزمنية.':null} onChange={onZone}/><p className="hint">المواعيد بالتوقيت المحلي للمنطقة المختارة. وقت الحفظ النظام بيراجع تعارض المواعيد مع مواعيد المدرس والطفل وحساب فترات التوقيت الصيفي، وفورم الإنشاء بيوريك التعارض قبل ما تحفظ. المطلوب {count} مواعيد.</p>
    {slots.map((s,i)=><div className="booking-slot" key={i}><WeekdaySelect label={'اليوم '+(i+1)} value={s.weekday} emptyValue={-1} placeholder="اختار اليوم" onChange={v=>update(i,{weekday:Number(v)})}/><LocalStartTimeField label="وقت البداية" value={s.start_local} onChange={v=>update(i,{start_local:v})}/><ActionButton shape="legacy" reasonVisible={false} onClick={()=>onChange(slots.filter((_,j)=>j!==i))} label={<>حذف الموعد</>} /></div>)}
    {/* B8-02: أول شرط ناقص بس، وخطوة واحدة. */}
    <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(slots.length>=count) }} onClick={()=>onChange([...slots,{weekday:-1,start_local:''}])} {...reasonAttrs(slots.length>=count ? addReason : null, 'add-slot-reason')} label={<>إضافة موعد</>} />
    {slots.length>=count && <DisabledReason id="add-slot-reason">{addReason}</DisabledReason>}</FormSection>;
}

import { ActionButton, WeekdaySelect, LocalStartTimeField, FormSection } from '../../../web/ui';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import type { BookingSlot } from './types';
import { lessonsText } from './validation';
import { TextField } from '../../../web/form';
export function ScheduleEditor({slots,count,tz,disabled,slotErrors,groupMessage,tzBinding,onChange,onZone,hasPackage=true}:{hasPackage?:boolean;slots:readonly BookingSlot[];count:number;tz:string;disabled:boolean;/** رسالة كل صف من عقد الحقول — الشاشة بتمرّرها، والصف بيعرضها تحت نفسه. */slotErrors?:readonly (string|undefined)[];/** رسالة المجموعة (عدد المواعيد مش مطابق للباقة) من عقد الحقول. */groupMessage?:string;/** ربط خانة المنطقة الزمنية بعقد الحقول. */tzBinding?:{id:string;required:boolean;error:string|undefined};onChange:(s:BookingSlot[])=>void;onZone:(tz:string)=>void}){
  function update(i:number,patch:Partial<BookingSlot>){onChange(slots.map((s,j)=>i===j?{...s,...patch}:s));}
  // ٩ ديسمبر ٢٠٢٦ (QA، البناء الحي): عدد المواعيد = حد الباقة بالظبط (٢ من ٢) حالة سليمة ومكتملة،
  // وكانت بتطلع تحذير «وصلت للحد الأسبوعي» بخط أحمر. التحذير بقى للحالة اللي فيها زيادة فعلية بس؛
  // الاكتمال بيتقال بجملة محايدة، والزرار لسه مقفول لأن الباقة مالهاش موعد زيادة.
  const over = count > 0 && slots.length > count;
  const addReason = count > 0
    ? (over
        ? `الجدول أكتر من حد الباقة: ${lessonsText(slots.length)} والحد ${lessonsText(count)} في الأسبوع. احذف موعد قبل ما تضيف.`
        : `الجدول كامل: ${lessonsText(count)} في الأسبوع، ودي كل مواعيد الباقة.`)
    : (hasPackage?'الباقة دي مش محددة الحصص، فمش بنضيف مواعيد. اختار باقة تانية.':'اختار الباقة الأول.');
  return <FormSection disabled={disabled} legend="الجدول الأسبوعي"><TextField label="المنطقة الزمنية" id={tzBinding?.id} required={tzBinding?.required} error={tzBinding?.error} dir="ltr" value={tz} placeholder="Africa/Cairo" disabled={disabled} reason={disabled?'الجدول مقفول، فمينفعش تعدّل المنطقة الزمنية.':null} onChange={onZone}/><p className="hint">المواعيد بالتوقيت المحلي للمنطقة المختارة. وقت الحفظ النظام بيراجع تعارض المواعيد مع مواعيد المدرس والطفل وحساب فترات التوقيت الصيفي، وفورم الإنشاء بيوريك التعارض قبل ما تحفظ. المطلوب {count} مواعيد.</p>
    {slots.map((s,i)=><div className="booking-slot" key={i}><WeekdaySelect label={'اليوم '+(i+1)} value={s.weekday} emptyValue={-1} placeholder="اختار اليوم" required={count>0} onChange={v=>update(i,{weekday:Number(v)})}/><LocalStartTimeField label="وقت البداية" value={s.start_local} required={count>0} onChange={v=>update(i,{start_local:v})}/><ActionButton shape="legacy" reasonVisible={false} onClick={()=>onChange(slots.filter((_,j)=>j!==i))} label={<>حذف الموعد</>} />{slotErrors?.[i]&&<p className="field-error">{slotErrors[i]}</p>}</div>)}
    {groupMessage&&<p className="field-error">{groupMessage}</p>}
    {/* B8-02: أول شرط ناقص بس، وخطوة واحدة. */}
    <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(slots.length>=count) }} onClick={()=>onChange([...slots,{weekday:-1,start_local:''}])} {...reasonAttrs(slots.length>=count ? addReason : null, 'add-slot-reason')} label={<>إضافة موعد</>} />
    {slots.length>=count && <DisabledReason id="add-slot-reason" tone={over?'warn':undefined}>{addReason}</DisabledReason>}</FormSection>;
}

import { Panel, LabelSelect } from '../../../web/ui';
import { TextField } from '../../../web/form';
import type { Me } from '../../../web/api';
import { labelFor } from '../../../web/labels';
import { CAPACITY_OVERRIDE_KEYS, CAPACITY_OVERRIDE_LABELS } from '../keys';
import { canOverrideCapacity } from './client';
import type { BookingCapacity } from './types';
export function CapacityWarning({capacity}:{capacity:BookingCapacity}){
  return <Panel aria-label="حد ساعات المدرس"><h4>حد ساعات المدرس</h4><dl className="sub-details"><dt>الدقائق المستخدمة</dt><dd>{capacity.used_minutes}</dd><dt>الحد الأقصى للدقائق</dt><dd>{capacity.max_minutes}</dd><dt>النسبة</dt><dd>{capacity.percent}%</dd><dt>نسبة التحذير</dt><dd>{capacity.warn_percent}%</dd><dt>قرب الحد</dt><dd>{capacity.near_limit?'نعم':'لا'}</dd><dt>عند الحد</dt><dd>{capacity.at_limit?'نعم':'لا'}</dd></dl><p className="hint">الأرقام الحالية من النظام، وقرار السماح بالحجز أو رفضه بيرجع للنظام.</p></Panel>;
}
/** ٩ ديسمبر ٢٠٢٦ (قرار المالك): الاستثناء مش «اختياري». الخانة بتظهر بس لما المدرس واصل الحد
 *  (يعني الحجز الجديد لازم يتجاوزه)، وساعتها السبب إجباري — لأنه هو اللي بيظهر في التفاصيل وفي سجل المراجعة.
 *  لو مش واصل الحد، الخانة مش موجودة خالص بدل ما تقعد فاضية اختيارية. */
export function CapacityOverride({me,capacity,value,note,disabled,message,noteMessage,onChange,onNote}:{me:Me;capacity:BookingCapacity|null|undefined;value:string;note:string;disabled:boolean;message?:string;noteMessage?:string;onChange:(v:string)=>void;onNote:(v:string)=>void}){
  if(!canOverrideCapacity(me)||!capacity?.at_limit)return null;
  const labels=CAPACITY_OVERRIDE_KEYS.map(key=>({key,label:CAPACITY_OVERRIDE_LABELS[key],default_label:CAPACITY_OVERRIDE_LABELS[key],customized:false}));
  return <><LabelSelect label="سبب تجاوز حد الساعات" required emptyLabel="اختار السبب" value={value} disabled={disabled} invalid={!!message} message={message} onChange={onChange} options={CAPACITY_OVERRIDE_KEYS.map(k=>({key:k,label:labelFor(labels,k)}))}/><TextField label="اكتب سبب تجاوز حد الساعات" required value={note} disabled={disabled} invalid={!!noteMessage} error={noteMessage} onChange={onNote}/><p className="hint">سبب تجاوز حد الساعات مطلوب: المفتاح تصنيف والملاحظة هي السبب — ده اللي هيظهر في التفاصيل وفي سجل المراجعة.</p></>;
}

import type { Me } from '../../../web/api';
import { labelFor } from '../../../web/labels';
import { CAPACITY_OVERRIDE_KEYS, CAPACITY_OVERRIDE_LABELS } from '../keys';
import { canOverrideCapacity } from './client';
import type { BookingCapacity } from './types';
export function CapacityWarning({capacity}:{capacity:BookingCapacity}){
  return <section className="card" aria-label="حد ساعات المدرس"><h4>حد ساعات المدرس — حسب السيرفر</h4><dl className="sub-details"><dt>الدقائق المستخدمة</dt><dd>{capacity.used_minutes}</dd><dt>الحد الأقصى للدقائق</dt><dd>{capacity.max_minutes}</dd><dt>النسبة</dt><dd>{capacity.percent}%</dd><dt>نسبة التحذير</dt><dd>{capacity.warn_percent}%</dd><dt>قرب الحد</dt><dd>{capacity.near_limit?'نعم':'لا'}</dd><dt>عند الحد</dt><dd>{capacity.at_limit?'نعم':'لا'}</dd></dl><p className="hint">الأرقام الحالية من السيرفر، وقرار السماح بالحجز أو رفضه بيرجع للسيرفر.</p></section>;
}
export function CapacityOverride({me,value,disabled,onChange}:{me:Me;value:string;disabled:boolean;onChange:(v:string)=>void}){
  if(!canOverrideCapacity(me))return null;
  const labels=CAPACITY_OVERRIDE_KEYS.map(key=>({key,label:CAPACITY_OVERRIDE_LABELS[key],default_label:CAPACITY_OVERRIDE_LABELS[key],customized:false}));
  return <label>سبب استثناء حد الساعات (اختياري)<select value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}><option value="">بدون استثناء</option>{CAPACITY_OVERRIDE_KEYS.map(k=><option key={k} value={k}>{labelFor(labels,k)}</option>)}</select></label>;
}

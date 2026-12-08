import { Panel } from '../../../web/ui/Panel';
import type { Me } from '../../../web/api';
import { labelFor } from '../../../web/labels';
import { CAPACITY_OVERRIDE_KEYS, CAPACITY_OVERRIDE_LABELS } from '../keys';
import { canOverrideCapacity } from './client';
import type { BookingCapacity } from './types';
import { LabelSelect } from '../../../web/ui/components';
export function CapacityWarning({capacity}:{capacity:BookingCapacity}){
  return <Panel aria-label="حد ساعات المدرس"><h4>حد ساعات المدرس</h4><dl className="sub-details"><dt>الدقائق المستخدمة</dt><dd>{capacity.used_minutes}</dd><dt>الحد الأقصى للدقائق</dt><dd>{capacity.max_minutes}</dd><dt>النسبة</dt><dd>{capacity.percent}%</dd><dt>نسبة التحذير</dt><dd>{capacity.warn_percent}%</dd><dt>قرب الحد</dt><dd>{capacity.near_limit?'نعم':'لا'}</dd><dt>عند الحد</dt><dd>{capacity.at_limit?'نعم':'لا'}</dd></dl><p className="hint">الأرقام الحالية من النظام، وقرار السماح بالحجز أو رفضه بيرجع للنظام.</p></Panel>;
}
export function CapacityOverride({me,value,disabled,onChange}:{me:Me;value:string;disabled:boolean;onChange:(v:string)=>void}){
  if(!canOverrideCapacity(me))return null;
  const labels=CAPACITY_OVERRIDE_KEYS.map(key=>({key,label:CAPACITY_OVERRIDE_LABELS[key],default_label:CAPACITY_OVERRIDE_LABELS[key],customized:false}));
  return <LabelSelect label="سبب استثناء حد الساعات (اختياري)" emptyLabel="بدون استثناء" value={value} disabled={disabled} onChange={onChange} options={CAPACITY_OVERRIDE_KEYS.map(k=>({key:k,label:labelFor(labels,k)}))}/>;
}

import { labelFor, type Label } from '../../../web/labels';
import type { Package } from './types';
export function PackagePicker({packages,currentPackageId,value,labels,disabled,onChange}:{packages:readonly Package[];currentPackageId?:string;value:string;labels:readonly Label[];disabled:boolean;onChange:(id:string)=>void}){
  return <label>الباقة<select value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}><option value="">اختار باقة نشطة</option>{packages.filter(p=>p.active||p.id===currentPackageId).map(p=><option key={p.id} value={p.id}>{labelFor(labels,p.key)} · {p.lesson_minutes} دقيقة × {p.lessons_per_week} أسبوعيًا{p.id===currentPackageId?(p.active?' (الباقة الحالية)':' (الباقة الحالية — غير نشطة)'):''}</option>)}</select></label>;
}

import { labelFor, type Label } from '../../../web/labels';
import type { Package } from './types';
import { LabelSelect } from '../../../web/ui/components';
export function PackagePicker({packages,currentPackageId,value,labels,disabled,onChange}:{packages:readonly Package[];currentPackageId?:string;value:string;labels:readonly Label[];disabled:boolean;onChange:(id:string)=>void}){
  return <LabelSelect label="الباقة" emptyLabel="اختار باقة نشطة" value={value} disabled={disabled} onChange={onChange} options={packages.filter(p=>p.active||p.id===currentPackageId).map(p=>({key:p.id,label:labelFor(labels,p.key)+' · '+p.lesson_minutes+' دقيقة × '+p.lessons_per_week+' أسبوعيًا'+(p.id===currentPackageId?(p.active?' (الباقة الحالية)':' (الباقة الحالية — غير نشطة)'):'')}))}/>;
}

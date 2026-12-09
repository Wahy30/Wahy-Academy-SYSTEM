import { labelFor, type Label } from '../../../web/labels';
import type { Package } from './types';
import { SearchSelect } from '../../../web/ui';
export function PackagePicker({packages,currentPackageId,value,labels,disabled,binding,onChange}:{packages:readonly Package[];currentPackageId?:string;value:string;labels:readonly Label[];disabled:boolean;binding?:{id:string;required:boolean;message:string|undefined};onChange:(id:string)=>void}){
  return <SearchSelect label="الباقة" emptyLabel="اختار باقة نشطة" value={value} disabled={disabled} id={binding?.id} required={binding?.required} message={binding?.message} onChange={onChange} options={packages.filter(p=>p.active||p.id===currentPackageId).map(p=>({key:p.id,label:labelFor(labels,p.key)+' · '+p.lesson_minutes+' دقيقة × '+p.lessons_per_week+' أسبوعيًا'+(p.id===currentPackageId?(p.active?' (الباقة الحالية)':' (الباقة الحالية — غير نشطة)'):'')}))}/>;
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { useCallback, useRef, useState } from 'react';
import type { Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { scopeFor } from '../../../contracts/permissions';
import { canReceiveTasks } from '../../../contracts/task-assignee';
import type { Role } from '../../../contracts/types';
import type { TaskScope } from '../../../contracts/types';
import { isUlid } from '../../../shared/ulid';
import { ErrorState, LoadingState, LinkButton, SearchSelect, StatusNotice, type SearchSelectOption } from '../../../web/ui';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { useResource } from '../../../web/useResource';
import { canLoadStaff, staffList, listFamilies, getFamily, inFamilyScope } from '../../families/ui/client';
import { listTeachers } from '../../teachers/ui/client';
import { validAssignee } from './client';
import { TextField } from '../../../web/form';

interface FieldProps {me:Me;value:string;onChange:(value:string)=>void;busy:boolean}
// ٩ ديسمبر ٢٠٢٦: الاختيار من قايمة بقى حقل البحث المشترك، والمرجع بالإيد اتنقل تحت «متقدم» —
// الموظف العادي بيختار بالاسم، والكتابة بالإيد للسيناريوهات المتقدمة بس. ولو المرجع مش موجود
// بنقول قبل الحفظ مش بعده.
function AdvancedRef({label,maxLength,value,onChange,busy,missing,note}:{label:string;maxLength:number;value:string;onChange:(v:string)=>void;busy:boolean;missing:boolean;note:string}){
  const [open,setOpen]=useState(false);
  return <div className="task-field-advanced">
    <LinkButton type="button" aria-expanded={open} disabled={busy} onClick={()=>setOpen(v=>!v)}>{'متقدم — كتابة المرجع بالإيد'}</LinkButton>
    {open&&<><TextField label={label} dir="ltr" autoComplete="off" maxLength={maxLength} value={value} disabled={busy} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={v=>onChange(v.trim())}/><p className="hint">{note}</p></>}
    {missing&&<StatusNotice tone="warning" text="مفيش سجل بالمرجع ده — راجع الرقم قبل الحفظ."/>}
  </div>;
}
// H: السيرفر بيحسب receives_tasks من المصفوفة الفعلية بنفس قاعدة تحقق الكتابة؛ الافتراضي احتياطي لرد قديم بس.
const receivesTasks=(u:{role:Role;receives_tasks?:boolean})=>u.receives_tasks??canReceiveTasks(u.role,{'tasks.read':scopeFor(u.role,'tasks.read')??undefined});
export function AssigneeField({me,scope,value,onChange,busy}:FieldProps&{scope:TaskScope}){
  const allowed=canLoadStaff(me);
  const {resource,reload}=useResource(allowed?'task-staff':null,s=>staffList(me,s));
  const candidates=resource.status==='ready'?resource.data.filter(u=>u.active&&validAssignee(u.id)&&receivesTasks(u)&&(scope==='family'||u.role!=='sales')&&(scope!=='system'||['owner','admin'].includes(u.role))):[];
  const known=candidates.find(u=>u.id===value)??null,missing=!!value&&!known&&resource.status==='ready';
  return <div className="task-field-group">
    {allowed&&resource.status==='ready'&&<SearchSelect label="اختيار المسؤول" emptyLabel="اختار من القائمة" value={value} disabled={busy} options={candidates.map(u=>({key:u.id,label:u.name,dir:'auto' as const}))} selectedLabel={known?.name??null} onChange={v=>{if(v)onChange(v);}}/>}
    {allowed&&resource.status==='loading'&&<LoadingState/>}
    {allowed&&resource.status==='error'&&<ErrorState message={resource.message} retry={busy?undefined:reload}/>}
    <AdvancedRef label="مرجع حساب المسؤول" maxLength={128} value={value} onChange={onChange} busy={busy} missing={missing} note="المرجع للمراجعة اليدوية بس — الاختيار من القايمة أضمن."/>
    <LinkButton type="button" disabled={busy} onClick={()=>onChange(me.user.id)}>اختيار حسابي</LinkButton>
    {!allowed&&<p className="hint">استخدم مرجع حساب الموظف أو اختار حسابك. صلاحية دليل المستخدمين زي ما هي.</p>}
    <p className="hint">السيستم بيتحقق من نشاط الحساب وصلاحية استلام المهمة.</p>
  </div>;
}
export function FamilyField({me,value,onChange,busy,contact}:FieldProps&{contact:boolean}){
  const allowed=permissionScope(me,'families.read')==='all';
  // بحث الاسم على السيرفر (`/families?name=`) بنفس النطاق — مش صفحة واحدة بالـPager.
  const labels=useRef(new Map<string,string>());
  const load=useCallback(async(query:string,signal:AbortSignal,cursor?:string)=>{
    const page=await listFamilies(me,{stage:'',phone:'',...(query?{name:query}:{}),cursor},signal);
    const options:SearchSelectOption[]=page.families.filter(f=>isUlid(f.id)&&inFamilyScope(me,f)&&(!contact||!f.contact_opt_out)).map(f=>{
      const label=f.parent_name??'أسرة بدون اسم';labels.current.set(f.id,label);return {key:f.id,label,dir:'auto' as const};
    });
    return {options,nextCursor:page.next_cursor};
  },[me,contact]);
  // المرجع اللي مش جاي من البحث (مكتوب بالإيد أو جاي من مهمة قديمة): بنسأل السيرفر عن الاسم،
  // ولو مش موجود بنقول قبل الحفظ مش بعده.
  const known=labels.current.get(value)??null;
  const lookup=useResource(allowed&&value&&!known?'task-family-check:'+value:null,s=>getFamily(me,value,s));
  const looked=lookup.resource.status==='ready'?(lookup.resource.data.family.parent_name??'أسرة بدون اسم'):null;
  const missing=allowed&&!!value&&!known&&lookup.resource.status==='error';
  return <div className="task-field-group">
    {allowed&&<SearchSelect label="اختيار الأسرة" emptyLabel="اختار الأسرة" placeholder="اكتب جزء من اسم الأسرة" noResultsLabel="مفيش أسرة قريبة من الاسم ده." value={value} disabled={busy} load={load} selectedLabel={known??looked} onChange={onChange}/>}
    <AdvancedRef label="مرجع الأسرة" maxLength={26} value={value} onChange={onChange} busy={busy} missing={missing} note="المرجع للمراجعة اليدوية — الاختيار من البحث أضمن."/>
    {contact&&<p className="hint">مهام التواصل مش متاحة للأسر اللي طلبت عدم التواصل.</p>}
  </div>;
}
export function TeacherField({me,value,onChange,busy}:FieldProps){
  const {resource,reload}=useResource(permissionScope(me,'teachers.read')==='all'?'task-teachers':null,s=>listTeachers(me,'',s));
  const choices=resource.status==='ready'?resource.data.filter(t=>isUlid(t.id)).map(t=>({id:t.id,name:t.name})):[];
  const known=choices.find(t=>t.id===value)??null,missing=!!value&&!known&&resource.status==='ready';
  return <div className="task-field-group">
    {resource.status==='loading'&&<LoadingState/>}
    {resource.status==='error'&&<ErrorState message={resource.message} retry={busy?undefined:reload}/>}
    {resource.status==='ready'&&<SearchSelect label="اختيار المدرس" emptyLabel="اختار من القائمة" value={value} disabled={busy} options={choices.map(t=>({key:t.id,label:t.name,dir:'auto' as const}))} selectedLabel={known?.name??null} onChange={v=>{if(v)onChange(v);}}/>}
    <AdvancedRef label="مرجع المدرس" maxLength={26} value={value} onChange={onChange} busy={busy} missing={missing} note="المرجع للمراجعة اليدوية بس — الاختيار من القايمة أضمن."/>
  </div>;
}

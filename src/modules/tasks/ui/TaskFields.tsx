// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { scopeFor } from '../../../contracts/permissions';
import { canReceiveTasks } from '../../../contracts/task-assignee';
import type { Role } from '../../../contracts/types';
import type { TaskScope } from '../../../contracts/types';
import { isUlid } from '../../../shared/ulid';
import { ErrorState, LoadingState } from '../../../web/ui/components';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { useResource } from '../../../web/useResource';
import { canLoadStaff, staffList, listFamilies, inFamilyScope } from '../../families/ui/client';
import { listTeachers } from '../../teachers/ui/client';
import { validAssignee } from './client';
import { Pager } from '../../../web/control-panel/Pager';
import { TextField } from '../../../web/form';
import { LabelSelect } from '../../../web/ui/components';
import { LinkButton } from '../../../web/ui/actions';

interface FieldProps {me:Me;value:string;onChange:(value:string)=>void;busy:boolean}
interface Choice {id:string;name:string}
function ChoiceSelect({label,choices,value,onChange,busy}:{label:string;choices:Choice[];value:string;onChange:(v:string)=>void;busy:boolean}){
  return <LabelSelect label={label} emptyLabel="اختار من القائمة" value={choices.some(c=>c.id===value)?value:''} disabled={busy} onChange={v=>{if(v)onChange(v);}} options={choices.map(c=>({key:c.id,label:c.name}))}/>;
}
// H: السيرفر بيحسب receives_tasks من المصفوفة الفعلية بنفس قاعدة تحقق الكتابة؛ الافتراضي احتياطي لرد قديم بس.
const receivesTasks=(u:{role:Role;receives_tasks?:boolean})=>u.receives_tasks??canReceiveTasks(u.role,{'tasks.read':scopeFor(u.role,'tasks.read')??undefined});
export function AssigneeField({me,scope,value,onChange,busy}:FieldProps&{scope:TaskScope}){
  const allowed=canLoadStaff(me);
  const {resource,reload}=useResource(allowed?'task-staff':null,s=>staffList(me,s));
  const candidates=resource.status==='ready'?resource.data.filter(u=>u.active&&validAssignee(u.id)&&receivesTasks(u)&&(scope==='family'||u.role!=='sales')&&(scope!=='system'||['owner','admin'].includes(u.role))):[];
  return <div className="task-field-group">
    {allowed&&resource.status==='ready'&&<ChoiceSelect label="اختيار المسؤول" choices={candidates} value={value} onChange={onChange} busy={busy}/>}
    {allowed&&resource.status==='loading'&&<LoadingState/>}
    {allowed&&resource.status==='error'&&<ErrorState message={resource.message} retry={busy?undefined:reload}/>}
    <TextField label="مرجع حساب المسؤول" dir="ltr" autoComplete="off" maxLength={128} value={value} disabled={busy} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={v=>onChange(v.trim())} />
    <LinkButton type="button" disabled={busy} onClick={()=>onChange(me.user.id)}>اختيار حسابي</LinkButton>
    {!allowed&&<p className="hint">استخدم مرجع حساب الموظف أو اختار حسابك. صلاحية دليل المستخدمين زي ما هي.</p>}
    <p className="hint">السيستم بيتحقق من نشاط الحساب وصلاحية استلام المهمة.</p>
  </div>;
}
export function FamilyField({me,value,onChange,busy,contact}:FieldProps&{contact:boolean}){
  const [cursors,setCursors]=useState<string[]>([]),cursor=cursors.at(-1);
  const {resource,reload}=useResource(permissionScope(me,'families.read')==='all'?JSON.stringify(['task-families',cursor??null]):null,s=>listFamilies(me,{stage:'',phone:'',cursor},s));
  const choices=resource.status==='ready'?resource.data.families.filter(f=>isUlid(f.id)&&inFamilyScope(me,f)&&(!contact||!f.contact_opt_out)).map(f=>({id:f.id,name:f.parent_name??'أسرة بدون اسم'})):[];
  return <div className="task-field-group">
    {resource.status==='loading'&&<LoadingState/>}
    {resource.status==='error'&&<ErrorState message={resource.message} retry={busy?undefined:reload}/>}
    {resource.status==='ready'&&<>
      <ChoiceSelect label="اختيار الأسرة" choices={choices} value={value} onChange={onChange} busy={busy}/>
      <Pager label="أسر المهام" canPrev={!busy&&cursors.length>0} canNext={!busy&&!!resource.data.next_cursor}
        prevReason={busy?'الطلب شغال دلوقتي.':null} nextReason={busy?'الطلب شغال دلوقتي.':'مفيش أسر تانية في البحث ده.'}
        onPrev={()=>setCursors(c=>c.slice(0,-1))} onNext={()=>{const next=resource.data.next_cursor;if(next)setCursors(c=>[...c,next]);}} />
    </>}
    <TextField label="مرجع الأسرة" dir="ltr" autoComplete="off" maxLength={26} value={value} disabled={busy} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={v=>onChange(v.trim())} />
    {contact&&<p className="hint">مهام التواصل مش متاحة للأسر اللي طلبت عدم التواصل.</p>}
  </div>;
}
export function TeacherField({me,value,onChange,busy}:FieldProps){
  const {resource,reload}=useResource(permissionScope(me,'teachers.read')==='all'?'task-teachers':null,s=>listTeachers(me,'',s));
  const choices=resource.status==='ready'?resource.data.filter(t=>isUlid(t.id)).map(t=>({id:t.id,name:t.name})):[];
  return <div className="task-field-group">
    {resource.status==='loading'&&<LoadingState/>}
    {resource.status==='error'&&<ErrorState message={resource.message} retry={busy?undefined:reload}/>}
    {resource.status==='ready'&&<ChoiceSelect label="اختيار المدرس" choices={choices} value={value} onChange={onChange} busy={busy}/>}
    <TextField label="مرجع المدرس" dir="ltr" autoComplete="off" maxLength={26} value={value} disabled={busy} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={v=>onChange(v.trim())} />
  </div>;
}

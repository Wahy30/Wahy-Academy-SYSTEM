import { api,HttpError,type Me } from '../../../../web/api';
import { permissionScope } from '../../../../web/access';
import { loadLabels,type Label } from '../../../../web/labels';
import { LIST_LIMIT_MAX } from '../../keys';
import type { Subscription,PackageRef } from '../types';
import type { Child,FamilyCard } from '../../../families/ui/client';
export const STUDENT_LIMIT=LIST_LIMIT_MAX,STUDENT_PAGE_SIZE=20;
export type StudentFilter={teacher_id:string;child_id:string;family_id:string};
export const emptyFilter:StudentFilter={teacher_id:'',child_id:'',family_id:''};
export type StudentPlan=Pick<Subscription,'id'|'child_id'|'family_id'|'teacher_id'>&{package:({key:PackageRef['key']|null;lesson_minutes:number|null;lessons_per_week:number|null})|null;start_date:string|null;status:'active'};
export type Student={id:string;familyId:string|null;plans:StudentPlan[]};
export type StudentList={students:Student[];limitReached:boolean;scopeMismatch:boolean};
export type StudentNames=Pick<Child,'id'>&{name:string|null;familyName:string|null;level:string|null;goal:string|null};
export type NamesResult={names:Record<string,StudentNames>;partial:boolean};
export const canReadStudents=(me:Me)=>{const s=permissionScope(me,'subscriptions.read');return s==='all'||s==='own';};
export const canReadStudentNames=(me:Me)=>{const s=permissionScope(me,'families.read');return canReadStudents(me)&&(s==='all'||s==='own');};
const obj=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
const id=(v:unknown):string|null=>typeof v==='string'&&/^[A-Za-z0-9:_-]{1,128}$/.test(v)?v:null;
const str=(v:unknown):string|null=>typeof v==='string'&&v.trim()?v:null;
const positive=(v:unknown):number|null=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0?v:null;
const bad=()=>new HttpError(500,'internal'),denied=()=>new HttpError(403,'forbidden');
export function validStudentFilter(q:StudentFilter){return Object.values(q).every(v=>v===''||id(v)!==null);}
async function ownTeacher(me:Me,signal:AbortSignal):Promise<string>{
  const scope=permissionScope(me,'teachers.read');if(scope!=='own'&&scope!=='all')throw denied();
  const p=obj(await api<unknown>('GET','/teachers/me',undefined,signal)),t=obj(p?.teacher),key=id(t?.id);
  if(!key||t?.user_id!==me.user.id||t.active!==true)throw denied();
  return key;
}
export async function loadStudents(me:Me,q:StudentFilter,signal:AbortSignal):Promise<StudentList>{
  if(!canReadStudents(me))throw denied();if(!validStudentFilter(q))throw new HttpError(400,'validation');
  const own=permissionScope(me,'subscriptions.read')==='own',teacher=own?await ownTeacher(me,signal):null;
  if(teacher&&q.teacher_id&&q.teacher_id!==teacher)throw denied();
  const params=new URLSearchParams({status:'active',limit:String(STUDENT_LIMIT)});
  for(const k of ['teacher_id','child_id','family_id'] as const)if(q[k])params.set(k,q[k]);
  if(teacher)params.set('teacher_id',teacher);
  const raw=obj(await api<unknown>('GET','/subscriptions?'+params,undefined,signal)),rows=raw?.subscriptions;
  if(!Array.isArray(rows)||rows.length>STUDENT_LIMIT)throw bad();
  const students=new Map<string,Student>(),seen=new Set<string>();let scopeMismatch=false;
  for(const value of rows){const s=obj(value);if(!s)throw bad();
    if(teacher&&s.teacher_id!==teacher){scopeMismatch=true;continue;}
    if(s.status!=='active'){if(s.status==='paused'||s.status==='stopped')continue;throw bad();}
    const key=id(s.id),child=id(s.child_id),family=id(s.family_id),t=id(s.teacher_id);
    if(!key||!child||!family||!t||seen.has(key))throw bad();seen.add(key);
    if((q.child_id&&child!==q.child_id)||(q.teacher_id&&t!==q.teacher_id))continue;
    // family_id may be canonicalized by the server; never infer or rewrite the returned identity.
    const pkg=obj(s.package),plan:StudentPlan={id:key,child_id:child,family_id:family,teacher_id:t,status:'active',start_date:str(s.start_date),package:pkg?{key:str(pkg.key),lesson_minutes:positive(pkg.lesson_minutes),lessons_per_week:positive(pkg.lessons_per_week)}:null};
    const existing=students.get(child);
    if(existing){existing.plans.push(plan);if(existing.familyId!==family)existing.familyId=null;}
    else students.set(child,{id:child,familyId:family,plans:[plan]});
  }
  return {students:[...students.values()],limitReached:rows.length===STUDENT_LIMIT,scopeMismatch};
}
export const studentCatalogs=['packages','subscription_statuses','child_levels','child_goals'] as const;
export type StudentLabels=Partial<Record<(typeof studentCatalogs)[number],Label[]>>;
export async function loadStudentLabels(me:Me,signal:AbortSignal):Promise<StudentLabels>{
  if(!canReadStudents(me)||permissionScope(me,'account.self')!=='all')throw denied();
  const results:StudentLabels={};
  await Promise.all(studentCatalogs.map(async k=>{try{results[k]=await loadLabels(k,signal);}catch(e){if(signal.aborted||e instanceof HttpError&&e.status===401)throw e;}}));return results;
}
async function familyNames(me:Me,familyId:string,students:readonly Student[],signal:AbortSignal):Promise<StudentNames[]>{
  if(!canReadStudentNames(me))throw denied();
  const raw=obj(await api<FamilyCard>('GET','/families/'+encodeURIComponent(familyId),undefined,signal)),f=obj(raw?.family);
  if(!f||f.id!==familyId||(permissionScope(me,'families.read')==='own'&&f.assignee_id!==me.user.id)||f.deleted_at!==null||f.anonymized_at!==null||f.merged_into_id!==null)return [];
  if(!Array.isArray(raw?.children))throw bad();
  const allowed=new Set(students.map(s=>s.id)),seen=new Set<string>(),out:StudentNames[]=[];
  for(const v of raw.children){const c=obj(v),key=id(c?.id);if(!c||!key||!allowed.has(key))continue;if(seen.has(key))throw bad();seen.add(key);
    out.push({id:key,name:str(c.name),familyName:str(f.parent_name),level:str(c.level_key),goal:str(c.goal_key)});
  }return out;
}
/** Only enrich one visible page, deduped by family and with at most four in flight. */
export async function loadStudentNames(me:Me,students:readonly Student[],signal:AbortSignal):Promise<NamesResult>{
  if(!canReadStudentNames(me))throw denied();if(students.length>STUDENT_PAGE_SIZE)throw bad();
  const groups=new Map<string,Student[]>(),names:Record<string,StudentNames>=Object.create(null);let partial=false;
  for(const s of students)if(s.familyId)groups.set(s.familyId,[...(groups.get(s.familyId)??[]),s]);
  const entries=[...groups.entries()];
  for(let i=0;i<entries.length;i+=4){if(signal.aborted)throw new Error('aborted');
    await Promise.all(entries.slice(i,i+4).map(async([familyId,rows])=>{try{for(const n of await familyNames(me,familyId,rows,signal))names[n.id]=n;}catch(e){if(signal.aborted||e instanceof HttpError&&e.status===401)throw e;if(!(e instanceof HttpError&&(e.status===403||e.status===404)))partial=true;}}));
  }return {names,partial};
}

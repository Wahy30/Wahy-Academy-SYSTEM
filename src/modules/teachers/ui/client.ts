import { api, HttpError, type Me } from '../../../web/api';
import { can, permissionScope } from '../../../web/access';
import { loadLabels, type Label } from '../../../web/labels';
import { canonicalZone, isIanaZone, isIsoDate, isLocalTime } from '../../../shared/time';
import { validJoinUrl } from '../../subscriptions/keys';
import { GENDER_KEYS, LANGUAGE_KEYS, SUBJECT_KEYS, OCCURRENCES_MAX_DAYS } from '../keys';
import { orderedSlots, orderedTeachers, slotChange, suspendBody, teacherBody, type Profile, type Teacher, type Slot, type Staff, type Range, type TeacherDraft, type SlotDraft } from './validation';
/**
 * المدرس قابل للاختيار في أي قايمة حجز/تعيين: نشط وله حساب دخول مربوط.
 * نفس شرط السيرفر (BOOKABLE_TEACHER_SQL) — القايمة بتعرض الكل وتقفل اللي مش مطابق بالسبب، مش تخفيه.
 */
export const teacherBookable = (t: { active: boolean; user_id: string | null }): boolean => t.active && !!t.user_id;
export const TEACHER_NO_ACCOUNT_REASON = 'من غير حساب دخول (مش هيقدر يدخل النظام)';
/** نص الرفض لما تحاول تحجز/تعيّن مدرس من غير حساب — السيرفر بيرفض برسالة إنجليزي، فبتتترجم هنا مرة واحدة. */
export const TEACHER_NOT_LINKED_MESSAGE = 'المدرس ده لسه من غير حساب دخول، فمش بيقدر يستلم حصص. كلّم المالك يفعّله، أو اختار مدرس تاني.';
export const teacherAccountLabel = (t: { user_id: string | null }): string => t.user_id ? 'الحساب: مفتوح' : 'الحساب: لسه من غير حساب دخول';

export type { Profile, Teacher, Slot, Staff } from './validation';
export const teacherCatalogs=['teacher_subjects','teacher_languages','teacher_genders','teacher_suspend_reasons'] as const;
export type TeacherLabels=Record<(typeof teacherCatalogs)[number],Label[]>;
export const readTeachers=(me:Me)=>{const s=permissionScope(me,'teachers.read');return s==='all'||s==='own';};
export const inTeacherScope=(me:Me,t:Pick<Teacher,'user_id'>)=>{const s=permissionScope(me,'teachers.read');return s==='all'||(s==='own'&&t.user_id===me.user.id);};
export const writeTeachers=(me:Me)=>readTeachers(me)&&permissionScope(me,'teachers.write')==='all';
export const writeAvailability=(me:Me,t:Teacher)=>inTeacherScope(me,t)&&(permissionScope(me,'teachers.availability.write')==='all'||(permissionScope(me,'teachers.availability.write')==='own'&&t.user_id===me.user.id&&t.active));
export const canLoadTeacherUsers=(me:Me)=>writeTeachers(me)&&can(me,'users.manage')&&me.user.role==='owner';
const denied=()=>new HttpError(403,'forbidden'), invalid=()=>new HttpError(400,'validation'), malformed=()=>new HttpError(500,'internal');
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const nonempty=(v:unknown):v is string=>typeof v==='string'&&!!v.trim();
const version=(v:unknown):v is string=>nonempty(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const keyArray=(v:unknown,keys:readonly string[]):v is string[]=>Array.isArray(v)&&v.every(k=>typeof k==='string'&&keys.includes(k))&&new Set(v).size===v.length;
const teacherPath=(id:string)=>'/teachers/'+encodeURIComponent(id);
const slotPath=(id:string,slotId:string)=>teacherPath(id)+'/availability/'+encodeURIComponent(slotId);
function parseTeacher(v:unknown):Teacher {
  if(!record(v)||!nonempty(v.id)||!(v.user_id===null||nonempty(v.user_id))||!nonempty(v.name)||typeof v.gender!=='string'||!(GENDER_KEYS as readonly string[]).includes(v.gender)||!keyArray(v.subjects,SUBJECT_KEYS)||!keyArray(v.languages,LANGUAGE_KEYS)||typeof v.max_weekly_minutes!=='number'||!Number.isInteger(v.max_weekly_minutes)||v.max_weekly_minutes<1||v.max_weekly_minutes>10080||typeof v.active!=='boolean'||!version(v.updated_at))throw malformed();
  return {id:v.id,user_id:v.user_id,name:v.name,gender:v.gender,subjects:v.subjects,languages:v.languages,max_weekly_minutes:v.max_weekly_minutes,active:v.active,updated_at:v.updated_at};
}
function parseSlot(v:unknown):Slot {
  if(!record(v)||!nonempty(v.id)||typeof v.weekday!=='number'||!Number.isInteger(v.weekday)||v.weekday<0||v.weekday>6||!isLocalTime(v.start_local)||!isLocalTime(v.end_local,true)||v.start_local>=v.end_local||!isIanaZone(v.tz)||!version(v.updated_at))throw malformed();
  return {id:v.id,weekday:v.weekday,start_local:v.start_local,end_local:v.end_local,tz:v.tz,updated_at:v.updated_at};
}
function parseProfile(data:unknown):Profile {
  if(!record(data)||!Array.isArray(data.availability))throw malformed();
  const teacher=parseTeacher(data.teacher),availability=orderedSlots(data.availability.map(parseSlot));
  if(new Set(availability.map(s=>s.id)).size!==availability.length)throw malformed();
  if('default_join_url' in data&&!(data.default_join_url===null||validJoinUrl(data.default_join_url)))throw malformed();
  return {teacher,availability,...('default_join_url' in data?{default_join_url:data.default_join_url as string|null}:{})};
}
function assertProfileScope(me:Me,p:Profile,id?:string){
  if(id!==undefined&&p.teacher.id!==id||!inTeacherScope(me,p.teacher))throw new HttpError(404,'not_found');
  return p;
}
export async function teacherLabels(signal:AbortSignal):Promise<TeacherLabels>{
  const entries=await Promise.all(teacherCatalogs.map(async k=>[k,await loadLabels(k,signal)] as const));
  return Object.fromEntries(entries) as TeacherLabels;
}
export async function listTeachers(me:Me,active:string,signal:AbortSignal,name=''):Promise<Teacher[]>{
  if(!readTeachers(me))throw denied();
  if(active!==''&&active!=='true'&&active!=='false')throw invalid();
  // بحث الاسم على السيرفر على كل المدرسين — مش على الصفحة المحملة.
  const q=new URLSearchParams();if(active)q.set('active',active);if(name.trim())q.set('name',name.trim());
  const data=await api<unknown>('GET','/teachers'+(q.size?'?'+q:''),undefined,signal);
  if(!record(data)||!Array.isArray(data.teachers))throw malformed();
  return orderedTeachers(data.teachers.map(parseTeacher).filter(t=>inTeacherScope(me,t)&&(active===''||t.active===(active==='true'))));
}
export type Suspension={id:string;at:string;lifted_at:string|null;actor_name:string|null;reason_key:string|null;note:string|null;linked_account:boolean;legacy:boolean};
function parseSuspension(v:unknown):Suspension {
  if(!record(v)||!nonempty(v.id)||!version(v.at)||!(v.lifted_at===null||version(v.lifted_at))||!(v.actor_name===null||nonempty(v.actor_name))||!(v.reason_key===null||nonempty(v.reason_key))||!(v.note===null||nonempty(v.note))||typeof v.linked_account!=='boolean'||typeof v.legacy!=='boolean')throw malformed();
  return {id:v.id,at:v.at,lifted_at:v.lifted_at,actor_name:v.actor_name,reason_key:v.reason_key,note:v.note,linked_account:v.linked_account,legacy:v.legacy};
}
export async function listSuspensions(me:Me,id:string,signal:AbortSignal):Promise<Suspension[]>{
  if(!writeTeachers(me))throw denied();
  const data=await api<unknown>('GET',teacherPath(id)+'/suspensions',undefined,signal);
  if(!Array.isArray(data))throw malformed();
  return data.map(parseSuspension);
}
export async function getTeacherProfile(me:Me,id:string,signal:AbortSignal):Promise<Profile>{
  if(!readTeachers(me))throw denied();
  const p=parseProfile(await api<unknown>('GET',teacherPath(id),undefined,signal));
  return assertProfileScope(me,p,id);
}
export async function getMyTeacher(me:Me,signal:AbortSignal):Promise<Profile>{
  if(!readTeachers(me))throw denied();
  const p=parseProfile(await api<unknown>('GET','/teachers/me',undefined,signal));
  if(p.teacher.user_id!==me.user.id)throw new HttpError(404,'not_found');
  return assertProfileScope(me,p);
}
export async function teacherUsers(me:Me,signal:AbortSignal):Promise<Staff[]>{
  if(!canLoadTeacherUsers(me))throw denied();
  const data=await api<unknown>('GET','/users',undefined,signal);
  if(!record(data)||!Array.isArray(data.users))throw malformed();
  return data.users.filter((u:unknown):u is Staff=>record(u)&&nonempty(u.id)&&nonempty(u.name)&&u.role==='teacher'&&u.active===true).map(u=>({id:u.id,name:u.name,role:u.role,active:u.active})).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}
const sameKeys=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every(k=>b.includes(k));
export async function saveTeacher(me:Me,draft:TeacherDraft,staff:readonly Staff[],signal:AbortSignal,original?:Teacher,confirmDuplicate=false):Promise<Profile>{
  if(!writeTeachers(me)||(original&&!inTeacherScope(me,original)))throw denied();
  const body=teacherBody(draft,original,staff,canLoadTeacherUsers(me));
  if(!body)throw invalid();
  // 8 ديسمبر 2026: الاسم المكرر بيرجع possible_duplicate؛ الإعادة بعلم confirm_duplicate هي اللي بتعدّي.
  const payload:Record<string,unknown>=confirmDuplicate?{...body,confirm_duplicate:true}:body;
  const p=parseProfile(await api<unknown>(original?'PATCH':'POST',original?teacherPath(original.id):'/teachers',payload,signal)),t=p.teacher;
  if((original&&t.id!==original.id)||!inTeacherScope(me,t)||t.name!==body.name||t.gender!==body.gender||!sameKeys(t.subjects,body.subjects)||!sameKeys(t.languages,body.languages)||t.max_weekly_minutes!==body.max_weekly_minutes||t.active!==body.active||t.user_id!==draft.user_id)throw malformed();
  return p;
}
const sameRange=(a:Range,b:Range)=>a.weekday===b.weekday&&a.start_local===b.start_local&&a.end_local===b.end_local&&canonicalZone(a.tz)===canonicalZone(b.tz);
export async function saveAvailability(me:Me,profile:Profile,draft:SlotDraft,signal:AbortSignal,slot?:Slot):Promise<Profile>{
  const t=profile.teacher;
  if(!writeAvailability(me,t))throw denied();
  const original=slot?profile.availability.find(s=>s.id===slot.id&&s.updated_at===slot.updated_at):undefined;
  if(slot&&!original)throw invalid();
  const change=slotChange(draft,profile.availability,original);
  if(!change)throw invalid();
  const p=parseProfile(await api<unknown>(original?'PATCH':'POST',original?slotPath(t.id,original.id):teacherPath(t.id)+'/availability',change.body,signal));
  if(p.teacher.id!==t.id||!inTeacherScope(me,p.teacher))throw malformed();
  if(original){
    if(!p.availability.some(s=>s.id===original.id&&sameRange(s,change.ranges[0]!)))throw malformed();
  }else{
    const before=new Set(profile.availability.map(s=>s.id));
    if(!change.ranges.every(r=>p.availability.some(s=>!before.has(s.id)&&sameRange(s,r))))throw malformed();
  }
  return p;
}
export async function deleteAvailability(me:Me,profile:Profile,slot:Slot,signal:AbortSignal):Promise<Profile>{
  const t=profile.teacher;
  if(!writeAvailability(me,t))throw denied();
  if(!profile.availability.some(s=>s.id===slot.id&&s.updated_at===slot.updated_at))throw invalid();
  const p=parseProfile(await api<unknown>('DELETE',slotPath(t.id,slot.id),{expected_updated_at:slot.updated_at},signal));
  if(p.teacher.id!==t.id||!inTeacherScope(me,p.teacher)||p.availability.some(s=>s.id===slot.id))throw malformed();
  return p;
}
export async function suspendTeacher(me:Me,t:Teacher,reason:string,note:string,signal:AbortSignal):Promise<Profile>{
  if(!writeTeachers(me)||!inTeacherScope(me,t)||!t.active)throw denied();
  const body=suspendBody(reason,note,t);
  if(!body)throw invalid();
  const p=parseProfile(await api<unknown>('POST',teacherPath(t.id)+'/suspend',body,signal));
  if(p.teacher.id!==t.id||!inTeacherScope(me,p.teacher)||p.teacher.active)throw malformed();
  return p;
}
export interface LocalSide { date:string; weekday:number; start:string; end:string; end_date:string }
export interface Occurrence { slot_ids:string[]; starts_at:string; ends_at:string; teacher:LocalSide&{tz:string}; cairo:LocalSide; client:(LocalSide&{tz:string})|null }
function side(v:unknown):LocalSide{
  if(!record(v)||!isIsoDate(v.date)||!isIsoDate(v.end_date)||typeof v.weekday!=='number'||!Number.isInteger(v.weekday)||v.weekday<0||v.weekday>6||!isLocalTime(v.start)||!isLocalTime(v.end,true))throw malformed();
  return {date:v.date,weekday:v.weekday,start:v.start,end:v.end,end_date:v.end_date};
}
function zonedSide(v:unknown):LocalSide&{tz:string}{
  if(!record(v)||!isIanaZone(v.tz))throw malformed();
  return {...side(v),tz:v.tz};
}
function occurrence(v:unknown):Occurrence{
  if(!record(v)||!version(v.starts_at)||!version(v.ends_at)||v.starts_at>=v.ends_at||!Array.isArray(v.slot_ids)||!v.slot_ids.length||!v.slot_ids.every(nonempty))throw malformed();
  return {slot_ids:v.slot_ids as string[],starts_at:v.starts_at,ends_at:v.ends_at,teacher:zonedSide(v.teacher),cairo:side(v.cairo),client:v.client===null?null:zonedSide(v.client)};
}
export async function getOccurrences(me:Me,t:Teacher,from:string,days:number,clientTz:string,signal:AbortSignal):Promise<Occurrence[]>{
  if(!inTeacherScope(me,t))throw denied();
  if(!isIsoDate(from)||!Number.isInteger(days)||days<1||days>OCCURRENCES_MAX_DAYS||(clientTz&&!isIanaZone(clientTz)))throw invalid();
  const q=new URLSearchParams({from,days:String(days)});
  if(clientTz)q.set('client_tz',clientTz);
  const v=await api<unknown>('GET',teacherPath(t.id)+'/availability?'+q,undefined,signal);
  if(!record(v)||v.teacher_id!==t.id||v.from!==from||v.days!==days||typeof v.active!=='boolean'||v.client_tz!==(clientTz||null)||!Array.isArray(v.occurrences))throw malformed();
  if(!v.active)return [];
  return v.occurrences.map(occurrence).sort((a,b)=>a.starts_at.localeCompare(b.starts_at)||a.ends_at.localeCompare(b.ends_at));
}

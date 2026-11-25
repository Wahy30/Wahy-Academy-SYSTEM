import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { loadLabels } from '../../../web/labels';
import type { Teacher } from '../../teachers/ui/client';
import { getMyTeacher } from '../../teachers/ui/client';
import { NOTE_MAX, STOP_REASON_KEYS, SUBSCRIPTION_STATUS_KEYS } from '../keys';
import { isIanaZone, isIsoDate } from '../../../shared/time';
import { instant, malformed, nonempty, nullableDate, nullableId, nullableInstant, oneOf, orderedLessons, orderedPackages, orderedSchedules, orderedSubscriptions, parseLesson, parsePackageRef, parsePrice, parseSchedule, record, unique, validCurrency, validLessonQuery, validMoney, validSubscriptionQuery } from './validation';
import type { FamilyNames, Lesson, LessonLabels, LessonQuery, Limited, Package, Subscription, SubscriptionLabels, SubscriptionQuery } from './types';
const denied=()=>new HttpError(403,'forbidden'),invalid=()=>new HttpError(400,'validation'),notFound=()=>new HttpError(404,'not_found');
export const readSubscriptions=(me:Me)=>permissionScope(me,'subscriptions.read')==='all';
export const readLessons=(me:Me)=>{const s=permissionScope(me,'subscriptions.read');return s==='all'||s==='own';};
export const seeMoney=(me:Me)=>permissionScope(me,'billing.read')==='all';
export const seeNotes=(me:Me)=>permissionScope(me,'subscriptions.write')==='all';
export const readFamilyNames=(me:Me)=>readSubscriptions(me)&&!!permissionScope(me,'families.read');
export const inFamilyNamesScope=(me:Me,f:FamilyNames)=>permissionScope(me,'families.read')==='all'||(permissionScope(me,'families.read')==='own'&&f.assignee_id===me.user.id);
const ownProfile=(me:Me,t:Teacher|null)=>t!==null&&t.user_id===me.user.id;
export const inLessonScope=(me:Me,l:Pick<Lesson,'teacher_id'>,own:Teacher|null)=>permissionScope(me,'subscriptions.read')==='all'||(permissionScope(me,'subscriptions.read')==='own'&&ownProfile(me,own)&&own?.id===l.teacher_id);
export async function ownLessonTeacher(me:Me,signal:AbortSignal):Promise<Teacher>{
  if(permissionScope(me,'subscriptions.read')!=='own')throw denied();
  return (await getMyTeacher(me,signal)).teacher;
}
export async function subscriptionLabels(me:Me,signal:AbortSignal):Promise<SubscriptionLabels>{
  if(!readSubscriptions(me))throw denied();
  const [packages,subscription_statuses,stop_reasons]=await Promise.all([loadLabels('packages',signal),loadLabels('subscription_statuses',signal),loadLabels('stop_reasons',signal)]);
  return {packages,subscription_statuses,stop_reasons};
}
export async function lessonLabels(me:Me,signal:AbortSignal):Promise<LessonLabels>{
  if(!readLessons(me))throw denied();
  const [lesson_statuses,changed_by_parties]=await Promise.all([loadLabels('lesson_statuses',signal),loadLabels('changed_by_parties',signal)]);
  return {lesson_statuses,changed_by_parties};
}
function parseSubscription(v:unknown,me:Me):Subscription{
  if(!record(v)||!nonempty(v.id)||!nonempty(v.child_id)||!nonempty(v.family_id)||!nonempty(v.teacher_id)||!oneOf(v.status,SUBSCRIPTION_STATUS_KEYS)||!oneOf(v.source,['manual','import'] as const)||!isIsoDate(v.start_date)||!nullableDate(v.end_date)||!nullableInstant(v.paused_at)||!nullableDate(v.pause_return_date)||!(v.pause_reservation_state===null||oneOf(v.pause_reservation_state,['held','released'] as const))||!nullableDate(v.pause_hold_until)||!nullableDate(v.pause_warning_on)||!nullableDate(v.pause_released_on)||!(v.stop_reason_key===null||oneOf(v.stop_reason_key,STOP_REASON_KEYS))||!nullableId(v.replaces_subscription_id)||!isIanaZone(v.schedule_tz)||!nullableDate(v.lessons_generated_until)||!Array.isArray(v.schedules)||!instant(v.created_at)||!instant(v.updated_at))throw malformed();
  const schedules=v.schedules.map(parseSchedule);if(!unique(schedules))throw malformed();
  const out:Subscription={id:v.id,child_id:v.child_id,family_id:v.family_id,teacher_id:v.teacher_id,package:v.package===null?null:parsePackageRef(v.package),status:v.status,source:v.source,start_date:v.start_date,end_date:v.end_date,paused_at:v.paused_at,pause_return_date:v.pause_return_date,pause_reservation_state:v.pause_reservation_state,pause_hold_until:v.pause_hold_until,pause_warning_on:v.pause_warning_on,pause_released_on:v.pause_released_on,stop_reason_key:v.stop_reason_key,replaces_subscription_id:v.replaces_subscription_id,schedule_tz:v.schedule_tz,lessons_generated_until:v.lessons_generated_until,schedules:orderedSchedules(schedules),created_at:v.created_at,updated_at:v.updated_at};
  if(seeMoney(me)){
    if(v.agreed_amount!==undefined&&v.agreed_amount!==null){if(!validMoney(v.agreed_amount))throw malformed();out.agreed_amount=v.agreed_amount;}
    if(v.currency!==undefined&&v.currency!==null){if(!validCurrency(v.currency))throw malformed();out.currency=v.currency;}
    if(v.price_list_id!==undefined){if(!nullableId(v.price_list_id))throw malformed();out.price_list_id=v.price_list_id;}
  }
  if(seeNotes(me))for(const k of ['stop_note','pause_note'] as const){const n=v[k];if(n!==undefined){if(n!==null&&(typeof n!=='string'||n.length>NOTE_MAX))throw malformed();out[k]=n as string|null;}}
  return out;
}
function parsePackage(v:unknown,me:Me):Package{
  if(!record(v)||typeof v.active!=='boolean')throw malformed();
  const out:Package={...parsePackageRef(v),active:v.active};
  if(seeMoney(me)&&v.prices!==undefined){if(!Array.isArray(v.prices))throw malformed();const prices=v.prices.map(parsePrice);if(!unique(prices))throw malformed();out.prices=prices;}
  return out;
}
function array(data:unknown,key:string):unknown[]{if(!record(data)||!Array.isArray(data[key]))throw malformed();return data[key] as unknown[];}
export async function listSubscriptions(me:Me,q:SubscriptionQuery,signal:AbortSignal):Promise<Limited<Subscription>>{
  if(!readSubscriptions(me))throw denied();
  if(!validSubscriptionQuery(q))throw invalid();
  const p=new URLSearchParams({limit:String(q.limit)});for(const k of ['status','teacher_id','child_id','family_id','pause_reservation_state'] as const)if(q[k])p.set(k,q[k]);
  const rows=array(await api<unknown>('GET','/subscriptions?'+p,undefined,signal),'subscriptions').map(v=>parseSubscription(v,me));
  if(!unique(rows))throw malformed();
  // family_id is canonicalized by server; do not discard a canonical replacement.
  return {rows:orderedSubscriptions(rows.filter(r=>(!q.status||r.status===q.status)&&(!q.teacher_id||r.teacher_id===q.teacher_id)&&(!q.child_id||r.child_id===q.child_id)&&(!q.pause_reservation_state||r.status==='paused'&&r.pause_reservation_state===q.pause_reservation_state))),limitReached:rows.length>=q.limit};
}
export async function getSubscription(me:Me,id:string,signal:AbortSignal):Promise<Subscription>{
  if(!readSubscriptions(me))throw denied();
  if(!nonempty(id))throw invalid();
  const v=await api<unknown>('GET','/subscriptions/'+encodeURIComponent(id),undefined,signal);
  if(!record(v))throw malformed();const s=parseSubscription(v.subscription,me);
  if(s.id!==id)throw notFound();return s;
}
export async function listPackages(me:Me,signal:AbortSignal):Promise<Package[]>{
  if(!readSubscriptions(me))throw denied();
  const rows=array(await api<unknown>('GET','/subscriptions/packages',undefined,signal),'packages').map(v=>parsePackage(v,me));
  if(!unique(rows))throw malformed();return orderedPackages(rows);
}
export async function listLessons(me:Me,q:LessonQuery,own:Teacher|null,signal:AbortSignal):Promise<Limited<Lesson>>{
  if(!readLessons(me))throw denied();
  if(permissionScope(me,'subscriptions.read')==='own'&&!ownProfile(me,own))throw denied();
  if(!validLessonQuery(q))throw invalid();
  if(q.teacher_id&&!inLessonScope(me,{teacher_id:q.teacher_id},own))throw denied();
  const p=new URLSearchParams({from:q.from,to:q.to,limit:String(q.limit)});for(const k of ['status','teacher_id','subscription_id'] as const)if(q[k])p.set(k,q[k]);
  const rows=array(await api<unknown>('GET','/lessons?'+p,undefined,signal),'lessons').map(parseLesson);
  if(!unique(rows))throw malformed();
  return {rows:orderedLessons(rows.filter(r=>inLessonScope(me,r,own)&&(!q.teacher_id||q.teacher_id===r.teacher_id)&&(!q.status||q.status===r.status)&&(!q.subscription_id||q.subscription_id===r.subscription_id)&&r.cairo.date>=q.from&&r.cairo.date<q.to)),limitReached:rows.length>=q.limit};
}
// The server scopes family detail; never keep the full family payload or contacts.
export async function familyNames(me:Me,id:string,signal:AbortSignal):Promise<FamilyNames>{
  if(!readFamilyNames(me))throw denied();
  if(!nonempty(id))throw invalid();
  const v=await api<unknown>('GET','/families/'+encodeURIComponent(id),undefined,signal);
  if(!record(v)||!record(v.family)||!nonempty(v.family.id)||!nonempty(v.family.assignee_id)||!(v.family.parent_name===null||typeof v.family.parent_name==='string')||!Array.isArray(v.children))throw malformed();
  const f=v.family,children=v.children.map(c=>{if(!record(c)||!nonempty(c.id)||!nonempty(c.name))throw malformed();return {id:c.id,name:c.name};});
  if(!unique(children))throw malformed();
  const out:FamilyNames={id:f.id as string,assignee_id:f.assignee_id as string,parent_name:f.parent_name as string|null,children};
  if(out.id!==id||!inFamilyNamesScope(me,out))throw notFound();return out;
}

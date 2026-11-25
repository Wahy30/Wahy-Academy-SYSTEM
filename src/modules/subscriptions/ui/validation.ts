import { CAIRO_TZ, addDays, isIanaZone, isIsoDate, isLocalTime, localDate } from '../../../shared/time';
import { CURRENCIES, type Currency } from '../../../contracts/types';
import { CHANGED_BY_PARTY_KEYS, LESSON_MINUTES, LESSON_STATUS_KEYS, LESSONS_PER_WEEK, LIST_LIMIT_MAX, NOTE_MAX, PACKAGE_KEYS, STOP_REASON_KEYS, SUBSCRIPTION_STATUS_KEYS } from '../keys';
import { HttpError } from '../../../web/api';
import type { LessonAction, LessonIntent, Lesson, LessonQuery, LocalSide, PackageRef, Price, Schedule, Subscription, SubscriptionQuery } from './types';
export const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const nonempty=(v:unknown):v is string=>typeof v==='string'&&!!v.trim();
export const instant=(v:unknown):v is string=>nonempty(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export const minute=(v:unknown):v is string=>instant(v)&&v.endsWith(':00.000Z');
export const oneOf=<T extends string|number>(v:unknown,keys:readonly T[]):v is T=>keys.includes(v as T);
export const nullableId=(v:unknown):v is string|null=>v===null||nonempty(v);
export const nullableDate=(v:unknown):v is string|null=>v===null||isIsoDate(v);
export const nullableInstant=(v:unknown):v is string|null=>v===null||instant(v);
export const validWeekday=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=6;
export const validMoney=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export const validCurrency=(v:unknown):v is Currency=>oneOf(v,CURRENCIES);
export const malformed=()=>new HttpError(500,'internal');
export const unique=(rows:readonly {id:string}[])=>new Set(rows.map(r=>r.id)).size===rows.length;
export const defaultSubscriptions=():SubscriptionQuery=>({status:'',teacher_id:'',child_id:'',family_id:'',pause_reservation_state:'',limit:100}); // TODO(owner): unconfirmed, owner to confirm.
export const defaultLessons=(now=new Date()):LessonQuery=>{const from=localDate(now,CAIRO_TZ);return {status:'',teacher_id:'',subscription_id:'',from,to:addDays(from,7),limit:100};}; // TODO(owner): unconfirmed, owner to confirm.
export const validLimit=(n:number)=>Number.isInteger(n)&&n>=1&&n<=LIST_LIMIT_MAX;
const optionalId=(v:string)=>v===''||nonempty(v);
export const validSubscriptionQuery=(q:SubscriptionQuery)=>validLimit(q.limit)&&(q.status===''||oneOf(q.status,SUBSCRIPTION_STATUS_KEYS))&&optionalId(q.teacher_id)&&optionalId(q.child_id)&&optionalId(q.family_id)&&(q.pause_reservation_state===''||oneOf(q.pause_reservation_state,['held','released']));
export const validLessonQuery=(q:LessonQuery)=>validLimit(q.limit)&&(q.status===''||oneOf(q.status,LESSON_STATUS_KEYS))&&optionalId(q.teacher_id)&&optionalId(q.subscription_id)&&isIsoDate(q.from)&&isIsoDate(q.to)&&q.from<q.to;
export const orderedSubscriptions=(rows:readonly Subscription[])=>[...rows].sort((a,b)=>b.start_date.localeCompare(a.start_date)||a.id.localeCompare(b.id));
export const orderedLessons=(rows:readonly Lesson[])=>[...rows].sort((a,b)=>a.starts_at.localeCompare(b.starts_at)||a.id.localeCompare(b.id));
export const orderedPackages=<T extends PackageRef>(rows:readonly T[])=>[...rows].sort((a,b)=>a.lesson_minutes-b.lesson_minutes||a.lessons_per_week-b.lessons_per_week);
export const orderedSchedules=(rows:readonly Schedule[])=>[...rows].sort((a,b)=>a.weekday-b.weekday||a.start_local.localeCompare(b.start_local)||a.id.localeCompare(b.id));
export function parseSide(v:unknown):LocalSide {
  if(!record(v)||!isIanaZone(v.tz)||!isIsoDate(v.date)||!isIsoDate(v.end_date)||!validWeekday(v.weekday)||!isLocalTime(v.start)||!isLocalTime(v.end,true))throw malformed();
  return {tz:v.tz,date:v.date,end_date:v.end_date,weekday:v.weekday,start:v.start,end:v.end};
}
export function parseCairo(v:unknown):LocalSide{const s=parseSide(v);if(s.tz!==CAIRO_TZ)throw malformed();return s;}
export function parsePackageRef(v:unknown):PackageRef {
  if(!record(v)||!nonempty(v.id)||!oneOf(v.key,PACKAGE_KEYS)||!oneOf(v.lesson_minutes,LESSON_MINUTES)||!oneOf(v.lessons_per_week,LESSONS_PER_WEEK)||v.key!=='m'+v.lesson_minutes+'_w'+v.lessons_per_week)throw malformed();
  return {id:v.id,key:v.key,lesson_minutes:v.lesson_minutes,lessons_per_week:v.lessons_per_week};
}
export function parsePrice(v:unknown):Price{
  if(!record(v)||!nonempty(v.id)||!validMoney(v.amount)||!validCurrency(v.currency)||!isIsoDate(v.effective_from))throw malformed();
  return {id:v.id,amount:v.amount,currency:v.currency,effective_from:v.effective_from};
}
export function parseSchedule(v:unknown):Schedule{
  if(!record(v)||!nonempty(v.id)||!validWeekday(v.weekday)||!isLocalTime(v.start_local)||!isIanaZone(v.tz)||!record(v.next)||!minute(v.next.starts_at))throw malformed();
  const local=parseSide(v.next.local);if(local.tz!==v.tz)throw malformed();
  return {id:v.id,weekday:v.weekday,start_local:v.start_local,tz:v.tz,next:{starts_at:v.next.starts_at,local,cairo:parseCairo(v.next.cairo)}};
}
export function parseLesson(v:unknown):Lesson{
  if(!record(v)||!nonempty(v.id)||!nonempty(v.subscription_id)||!nonempty(v.family_id)||!nonempty(v.teacher_id)||!nullableId(v.schedule_id)||!nullableDate(v.local_date)||!minute(v.starts_at)||!instant(v.ends_at)||!oneOf(v.duration_min,LESSON_MINUTES)||!oneOf(v.status,LESSON_STATUS_KEYS)||!(v.changed_by_party===null||oneOf(v.changed_by_party,CHANGED_BY_PARTY_KEYS))||!nullableId(v.rescheduled_to_id)||!nullableId(v.makeup_of_id)||!instant(v.updated_at))throw malformed();
  if(Date.parse(v.ends_at)-Date.parse(v.starts_at)!==v.duration_min*60_000)throw malformed();
  // Explicit allowlist: never copy lesson notes or unknown personal fields.
  return {id:v.id,subscription_id:v.subscription_id,family_id:v.family_id,teacher_id:v.teacher_id,schedule_id:v.schedule_id,local_date:v.local_date,starts_at:v.starts_at,ends_at:v.ends_at,duration_min:v.duration_min,cairo:parseCairo(v.cairo),client:v.client===null?null:parseSide(v.client),status:v.status,changed_by_party:v.changed_by_party,rescheduled_to_id:v.rescheduled_to_id,makeup_of_id:v.makeup_of_id,updated_at:v.updated_at};
}

export const ATTENDANCE_STATUSES=['held','student_absent','teacher_absent'] as const;
export const validNote=(v:unknown):v is string=>typeof v==='string'&&v.length<=NOTE_MAX;
export const futureMinute=(v:unknown,now:Date)=>minute(v)&&Date.parse(v)>now.getTime();
export function lessonActionBody(row:Lesson,a:LessonAction,now=new Date()):Record<string,unknown>|null{
  if(!nonempty(row.id)||!instant(row.updated_at))return null;
  const version={expected_updated_at:row.updated_at};
  if(a.kind==='substitute')return nonempty(a.teacher_id)&&a.teacher_id!==row.teacher_id?{...version,teacher_id:a.teacher_id}:null;
  if(!validNote(a.note))return null;
  const note=a.note.trim()||null;
  if(a.kind==='attendance')return oneOf(a.status,ATTENDANCE_STATUSES)?{...version,status:a.status,note}:null;
  if(!oneOf(a.changed_by_party,CHANGED_BY_PARTY_KEYS))return null;
  if(a.kind==='cancel')return {...version,changed_by_party:a.changed_by_party,note};
  if(a.kind!=='reschedule'||!futureMinute(a.starts_at,now)||(a.teacher_id!==undefined&&!nonempty(a.teacher_id)))return null;
  return {...version,changed_by_party:a.changed_by_party,starts_at:a.starts_at,...(a.teacher_id===undefined?{}:{teacher_id:a.teacher_id}),note};
}
/** Keep only non-personal intent for explicit read-only review; never retain notes for replay. */
export function lessonIntent(a:LessonAction):LessonIntent{
  switch(a.kind){
    case 'attendance':return {kind:a.kind,status:a.status};
    case 'substitute':return {kind:a.kind,teacher_id:a.teacher_id};
    case 'cancel':return {kind:a.kind,changed_by_party:a.changed_by_party};
    case 'reschedule':return {kind:a.kind,changed_by_party:a.changed_by_party,starts_at:a.starts_at,teacher_id:a.teacher_id};
  }
}

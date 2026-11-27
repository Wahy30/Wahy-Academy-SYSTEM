import { ApiError } from '../../contracts/api';
export const ABSENCE_SETTINGS={enabled:'assistant.absence_warning_enabled',threshold:'assistant.absence_warning_threshold'} as const;
export type AbsenceRaw=Record<keyof typeof ABSENCE_SETTINGS,string|null>;
export const invalid=():never=>{throw new ApiError('validation','invalid absence warning input');};
export const conflict=():never=>{throw new ApiError('conflict','absence warning changed or unavailable');};
export const forbidden=():never=>{throw new ApiError('forbidden','absence warning access denied');};
export function exact(input:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!input||typeof input!=='object'||Array.isArray(input)||(Object.getPrototypeOf(input)!==Object.prototype&&Object.getPrototypeOf(input)!==null))return invalid();
 const actual=Reflect.ownKeys(input);if(actual.length!==keys.length||actual.some(k=>typeof k!=='string'||!keys.includes(k)||!('value' in Object.getOwnPropertyDescriptor(input,k)!)))return invalid();return input as Record<string,unknown>;
}
function thresholdOf(v:unknown){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<2||v>10)return invalid();return v;}
export function absenceConfig(raw:AbsenceRaw){try{const enabled:unknown=raw.enabled===null?false:JSON.parse(raw.enabled);if(typeof enabled!=='boolean')return conflict();return {enabled,threshold:thresholdOf(raw.threshold===null?2:JSON.parse(raw.threshold))};}catch{return conflict();}}
export function instant(v:unknown):number{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return invalid();const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v)return invalid();return n;}
export type AttendanceStatus='scheduled'|'held'|'student_absent'|'teacher_absent'|'cancelled'|'rescheduled';
export type AttendanceFact={lessonKey:string;startsAt:string;recordedAt:string;status:AttendanceStatus};
const statuses:readonly string[]=['scheduled','held','student_absent','teacher_absent','cancelled','rescheduled'];
type Assessment={kind:'conflict'}|{kind:'not_due'}|{kind:'due';first:string;last:string;lastHeld:string|null};
// Only one subscription's trusted complete projection as of now. Recording time establishes visibility; lesson time establishes order.
export function assessAbsence(facts:readonly AttendanceFact[],asOf:string,threshold:number):Assessment{
 const now=instant(asOf);thresholdOf(threshold);if(!Array.isArray(facts)||facts.length>500)return invalid();
 const unique=new Map<string,AttendanceFact>();
 for(const raw of facts){
  const f=exact(raw,['lessonKey','startsAt','recordedAt','status']),start=instant(f.startsAt),recorded=instant(f.recordedAt);
  if(typeof f.lessonKey!=='string'||!/^demo_[a-z0-9_]{1,60}$/.test(f.lessonKey)||typeof f.status!=='string'||!statuses.includes(f.status)||recorded>now||(['held','student_absent','teacher_absent'].includes(f.status)&&recorded<start))return invalid();
  const item=f as unknown as AttendanceFact,old=unique.get(item.lessonKey);
  if(old&&(old.startsAt!==item.startsAt||old.status!==item.status))return {kind:'conflict'};
  unique.set(item.lessonKey,item);
 }
 const ordered=[...unique.values()].filter(f=>instant(f.startsAt)<=now).sort((a,b)=>a.startsAt.localeCompare(b.startsAt)||a.lessonKey.localeCompare(b.lessonKey));
 if(ordered.some((f,i)=>i>0&&f.startsAt===ordered[i-1]!.startsAt))return {kind:'conflict'};
 let streak:AttendanceFact[]=[],lastHeld:string|null=null;
 for(const f of ordered){
  if(f.status==='held'){lastHeld=f.startsAt;streak=[];}
  else if(f.status==='scheduled'){streak=[];} // unknown past attendance cannot be inferred
  else if(f.status==='student_absent')streak.push(f);
  // Teacher absence/cancellation/reschedule is neutral, not a break or an absence.
 }
 if(streak.length<threshold)return {kind:'not_due'};
 return {kind:'due',first:streak[0]!.startsAt,last:streak[streak.length-1]!.startsAt,lastHeld};
}

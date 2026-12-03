import { addDays, CAIRO_TZ, isIanaZone, isIsoDate, isLocalTime, localDate } from '../../../shared/time';
import { CHILD_LEVEL_KEYS } from '../../families/keys';
import { TRIAL_STATUS_KEYS, TRIAL_MIN_MINUTES, TRIAL_MAX_MINUTES, LIST_LIMIT_MAX, SLOTS_MAX_DAYS, type TrialStatus } from '../keys';
export type { TrialStatus } from '../keys';
export interface LocalSide { tz:string;date:string;weekday:number;start:string;end:string;end_date:string }
export interface TrialReport { level_key:string|null;plan:string|null;lessons_per_week:number|null;submitted_at:string }
export interface Trial { id:string;child_id:string;family_id:string;teacher_id:string;status:TrialStatus;starts_at:string;ends_at:string;duration_min:number;cairo:LocalSide;client:LocalSide|null;rescheduled_from_id:string|null;waiting_group_link:boolean;group_stage:'link_pending'|'join_pending'|'joined'|null;group_link_deadline_at:string|null;group_link_sent_at:string|null;group_joined_at:string|null;report:TrialReport|null;offer_sent_at:string|null;created_at:string;updated_at:string;/** اسم الطفل من السيرفر — للمراجع؛ غايبه معناها مش متاح. */child_name?:string|null }
export interface BookingFamily { id:string;assignee_id:string;parent_name:string|null;timezone:string|null;stage_key:string;deleted_at:string|null;merged_into_id:string|null;anonymized_at:string|null;contact_opt_out:boolean;children:{id:string;name:string}[] }
export interface FamilyChoice { id:string;assignee_id:string;parent_name:string|null }
export interface ListQuery { from:string;to:string;status:string;teacher_id:string;family_id:string;waiting_group_link:string;limit:number }
export interface SlotQuery { teacher_id:string;from:string;days:number;duration_min:number;family_id?:string;client_tz?:string }
export interface Window { starts_at:string;ends_at:string;cairo:LocalSide;client:LocalSide|null }
export interface SlotResult { teacher_id:string;duration_min:number|null;bookable:boolean;client_tz:string|null;slots:Window[] }
export interface Placement { teacher_id:string;starts_at:string;duration_min:number }
export interface Selection { query:SlotQuery;result:SlotResult;starts_at:string }
export type Action={kind:'attendance';status:'attended'|'no_show'}|{kind:'group';group_link_sent?:boolean;group_joined?:boolean}|{kind:'cancel'}|{kind:'offer'}|{kind:'report';level_key:string;plan:string;lessons_per_week:number};
export const isRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const nonempty=(v:unknown):v is string=>typeof v==='string'&&!!v.trim();
export const isInstant=(v:unknown):v is string=>nonempty(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export const isMinute=(v:unknown):v is string=>isInstant(v)&&v.endsWith(':00.000Z');
export const isStatus=(v:unknown):v is TrialStatus=>typeof v==='string'&&(TRIAL_STATUS_KEYS as readonly string[]).includes(v);
export const isLevel=(v:unknown):v is string=>typeof v==='string'&&(CHILD_LEVEL_KEYS as readonly string[]).includes(v);
export const validDuration=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=TRIAL_MIN_MINUTES&&v<=TRIAL_MAX_MINUTES;
export const validDays=(v:number)=>Number.isInteger(v)&&v>=1&&v<=SLOTS_MAX_DAYS;
export const validStart=(v:unknown,now:Date):v is string=>isMinute(v)&&Date.parse(v)>now.getTime();
export const orderedTrials=(rows:readonly Trial[])=>[...rows].sort((a,b)=>a.starts_at.localeCompare(b.starts_at)||a.id.localeCompare(b.id));
export const orderedWindows=(rows:readonly Window[])=>[...rows].sort((a,b)=>a.starts_at.localeCompare(b.starts_at)||a.ends_at.localeCompare(b.ends_at));
export const defaultList=(now=new Date()):ListQuery=>{const from=localDate(now,CAIRO_TZ);return {from,to:addDays(from,7),status:'',teacher_id:'',family_id:'',waiting_group_link:'',limit:100};}; // TODO(owner): unconfirmed range; to is exclusive.
export const validList=(q:ListQuery)=>isIsoDate(q.from)&&isIsoDate(q.to)&&q.from<q.to&&(q.status===''||isStatus(q.status))&&(q.teacher_id===''||nonempty(q.teacher_id))&&(q.family_id===''||nonempty(q.family_id))&&(q.waiting_group_link===''||q.waiting_group_link==='true')&&Number.isInteger(q.limit)&&q.limit>=1&&q.limit<=LIST_LIMIT_MAX;
export const familyOpen=(f:BookingFamily)=>!f.deleted_at&&!f.merged_into_id&&!f.anonymized_at&&f.stage_key!=='disqualified';
export function validSlotQuery(q:SlotQuery):boolean {
  return nonempty(q.teacher_id)&&isIsoDate(q.from)&&validDays(q.days)&&validDuration(q.duration_min)&&(q.family_id===undefined||nonempty(q.family_id))&&(q.client_tz===undefined||isIanaZone(q.client_tz))&&!(q.family_id!==undefined&&q.client_tz!==undefined);
}
export const slotKey=(q:SlotQuery)=>JSON.stringify([q.teacher_id,q.from,q.days,q.duration_min,q.family_id??null,q.client_tz??null]);
export function placement(selection:Selection,now:Date):Placement|null {
  const {query:q,result:r,starts_at:start}=selection;
  if(!validSlotQuery(q)||!r.bookable||r.teacher_id!==q.teacher_id||r.duration_min!==q.duration_min||!validStart(start,now))return null;
  const end=Date.parse(start)+q.duration_min*60_000;
  if(!r.slots.some(w=>Date.parse(start)>=Date.parse(w.starts_at)&&end<=Date.parse(w.ends_at)))return null;
  return {teacher_id:q.teacher_id,starts_at:start,duration_min:q.duration_min};
}
export const bookingBody=(family:BookingFamily,childId:string,s:Selection,now:Date)=>
  nonempty(childId)&&familyOpen(family)&&family.children.some(c=>c.id===childId)&&s.query.family_id===family.id?(()=>{const p=placement(s,now);return p?{child_id:childId,...p}:null;})():null;
export function reportBody(level:unknown,plan:unknown,lessons:unknown){
  if(typeof plan!=='string'||typeof lessons!=='number')return null;
  const clean=plan.trim();
  if(!isLevel(level)||!clean||clean==='[REDACTED]'||clean.length>2000||!Number.isInteger(lessons)||lessons<1||lessons>7)return null;
  return {level_key:level,plan:clean,lessons_per_week:lessons};
}
export function actionBody(t:Trial,a:Action):Record<string,unknown>|null{
  if(!nonempty(t.id)||!isInstant(t.updated_at))return null;
  const expected_updated_at=t.updated_at;
  switch(a.kind){
    case 'attendance':return a.status==='attended'||a.status==='no_show'?{expected_updated_at,status:a.status}:null;
    case 'group':return a.group_link_sent===true||a.group_joined===true?{expected_updated_at,...(a.group_link_sent===true?{group_link_sent:true}:{}),...(a.group_joined===true?{group_joined:true}:{})}:null;
    case 'report':{const body=reportBody(a.level_key,a.plan,a.lessons_per_week);return body?{expected_updated_at,...body}:null;}
    case 'cancel':case 'offer':return {expected_updated_at};
  }
}
export const validSide=(v:unknown):v is LocalSide=>isRecord(v)&&isIanaZone(v.tz)&&isIsoDate(v.date)&&isIsoDate(v.end_date)&&typeof v.weekday==='number'&&Number.isInteger(v.weekday)&&v.weekday>=0&&v.weekday<=6&&isLocalTime(v.start)&&isLocalTime(v.end,true);

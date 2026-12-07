import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { loadLabels, type Label } from '../../../web/labels';
import { CAIRO_TZ, isIanaZone } from '../../../shared/time';
import { listFamilies, getFamily, inFamilyScope, readFamilies } from '../../families/ui/client';
import { getHistory } from '../../pipeline/ui/client';
import { STAGE_KEYS } from '../../../contracts/types';
import { inTeacherScope, readTeachers, type Teacher } from '../../teachers/ui/client';
import { actionBody, bookingBody, familyOpen, isInstant, isLevel, isMinute, isRecord, isStatus, nonempty, orderedTrials, orderedWindows, placement, validDuration, validList, validSide, validSlotQuery, type Action, type BookingFamily, type FamilyChoice, type ListQuery, type Selection, type SlotQuery, type SlotResult, type Trial, type TrialReport, type Window } from './validation';
export type { Action, BookingFamily, FamilyChoice, ListQuery, Selection, SlotQuery, SlotResult, Trial, Window } from './validation';
export type TrialLabels={trial_statuses:Label[];child_levels:Label[]};
const denied=()=>new HttpError(403,'forbidden'),invalid=()=>new HttpError(400,'validation'),malformed=()=>new HttpError(500,'internal'),notFound=()=>new HttpError(404,'not_found');
export const readTrials=(me:Me)=>permissionScope(me,'trials.read')==='all'||(permissionScope(me,'trials.read')==='own'&&me.user.role==='teacher');
export const inTrialScope=(me:Me,t:Pick<Trial,'teacher_id'>,own:Teacher|null)=>permissionScope(me,'trials.read')==='all'||(permissionScope(me,'trials.read')==='own'&&me.user.role==='teacher'&&own!==null&&own.user_id===me.user.id&&own.id===t.teacher_id);
export const writeTrials=(me:Me)=>readTrials(me)&&permissionScope(me,'trials.write')==='all';
export const canBook=(me:Me)=>writeTrials(me)&&readFamilies(me)&&readTeachers(me);
export const canSeeReport=(me:Me)=>me.user.role!=='marketing';
export const canReadTrialFamily=(me:Me)=>readTrials(me)&&readFamilies(me)&&me.user.role!=='teacher';
// Current server policy: sales trials.read/write=all while families.read=own.
// Existing trial actions must not depend on readable family details. Only new booking requires that scope.
export function canAct(me:Me,t:Trial,own:Teacher|null,kind:Action['kind'],now=new Date()):boolean {
  if(!inTrialScope(me,t,own))return false;
  if(kind==='report'){
    const scope=permissionScope(me,'trials.report');
    return t.status==='attended'&&canSeeReport(me)&&!(t.report&&t.report.plan===null)&&(scope==='all'||(scope==='own'&&own!==null&&own.user_id===me.user.id&&own.id===t.teacher_id&&own.active&&!t.offer_sent_at));
  }
  if(!writeTrials(me))return false;
  if(kind==='offer')return t.status==='attended'&&!t.offer_sent_at;
  if(kind==='attendance')return t.status==='booked'&&Date.parse(t.starts_at)<=now.getTime();
  return t.status==='booked';
}
export const canRebook=(me:Me,t:Trial,own:Teacher|null,known:readonly Trial[],family?:BookingFamily|null)=>writeTrials(me)&&inTrialScope(me,t,own)&&(t.status==='booked'||t.status==='no_show')&&!known.some(r=>r.rescheduled_from_id===t.id)&&(!family||familyOpen(family));
const nullableId=(v:unknown):v is string|null=>v===null||nonempty(v);
const nullableTime=(v:unknown):v is string|null=>v===null||isInstant(v);
const groupStage=(v:unknown):v is Trial['group_stage']=>v===null||v==='link_pending'||v==='join_pending'||v==='joined';
const duplicate=(rows:readonly {id:string}[])=>new Set(rows.map(r=>r.id)).size!==rows.length;
function parseReport(v:unknown,me:Me):TrialReport|null {
  if(v===null)return null;
  if(!isRecord(v)||!isInstant(v.submitted_at))throw malformed();
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Erased-family reports hide only the plan (what the handler erases); level and lessons per week stay.
  if(!canSeeReport(me)||(v.level_key===null&&v.plan===null&&v.lessons_per_week===null))return {level_key:null,plan:null,lessons_per_week:null,submitted_at:v.submitted_at};
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if(!isLevel(v.level_key)||!(me.user.role==='sales'&&v.plan===null)&& (typeof v.plan!=='string'||!v.plan.trim()||v.plan.length>2000)||typeof v.lessons_per_week!=='number'||!Number.isInteger(v.lessons_per_week)||v.lessons_per_week<1||v.lessons_per_week>7)throw malformed();
  return {level_key:v.level_key,plan:typeof v.plan==='string'&&v.plan!=='[REDACTED]'?v.plan:null,lessons_per_week:v.lessons_per_week,submitted_at:v.submitted_at};
}
function parseTrial(v:unknown,me:Me):Trial {
  if(!isRecord(v)||!nonempty(v.id)||!nonempty(v.child_id)||!nonempty(v.family_id)||!nonempty(v.teacher_id)||!isStatus(v.status)||!isMinute(v.starts_at)||!isInstant(v.ends_at)||!validDuration(v.duration_min)||Date.parse(v.ends_at)-Date.parse(v.starts_at)!==v.duration_min*60_000||!validSide(v.cairo)||v.cairo.tz!==CAIRO_TZ||!(v.client===null||validSide(v.client))||!nullableId(v.rescheduled_from_id)||typeof v.waiting_group_link!=='boolean'||!groupStage(v.group_stage)||!nullableTime(v.group_link_deadline_at)||!nullableTime(v.group_link_sent_at)||!nullableTime(v.group_joined_at)||!nullableTime(v.offer_sent_at)||!isInstant(v.created_at)||!isInstant(v.updated_at))throw malformed();
  return {id:v.id,child_id:v.child_id,family_id:v.family_id,teacher_id:v.teacher_id,status:v.status,starts_at:v.starts_at,ends_at:v.ends_at,duration_min:v.duration_min,cairo:v.cairo,client:v.client,rescheduled_from_id:v.rescheduled_from_id,waiting_group_link:v.waiting_group_link,group_stage:v.group_stage,group_link_deadline_at:v.group_link_deadline_at,group_link_sent_at:v.group_link_sent_at,group_joined_at:v.group_joined_at,report:parseReport(v.report,me),offer_sent_at:v.offer_sent_at,created_at:v.created_at,updated_at:v.updated_at,...(typeof v.child_name==='string'&&v.child_name?{child_name:v.child_name}:{})};
}
function parseEnvelope(data:unknown,me:Me):Trial{if(!isRecord(data))throw malformed();return parseTrial(data.trial,me);}
const path=(id:string)=>'/trials/'+encodeURIComponent(id);
export async function trialLabels(signal:AbortSignal):Promise<TrialLabels>{const [trial_statuses,child_levels]=await Promise.all([loadLabels('trial_statuses',signal),loadLabels('child_levels',signal)]);return {trial_statuses,child_levels};}
/** newest: قايمة التجارب (زي أودو، طلب أحمد 7 ديسمبر) بتطلب الأحدث الأول من السيرفر. */
export async function listTrials(me:Me,q:ListQuery,own:Teacher|null,signal:AbortSignal,newest=false):Promise<Trial[]>{
  if(!readTrials(me)||(permissionScope(me,'trials.read')==='own'&&(!own||own.user_id!==me.user.id)))throw denied();
  if(!validList(q))throw invalid();
  if(q.teacher_id&&!inTrialScope(me,{teacher_id:q.teacher_id},own))throw denied();
  const p=new URLSearchParams({from:q.from,to:q.to,limit:String(q.limit)});
  for(const k of ['status','teacher_id','family_id','waiting_group_link'] as const)if(q[k])p.set(k,q[k]);
  if(newest)p.set('order','desc');
  const data=await api<unknown>('GET','/trials?'+p,undefined,signal);
  if(!isRecord(data)||!Array.isArray(data.trials))throw malformed();
  const rows=data.trials.map(v=>parseTrial(v,me));
  if(duplicate(rows))throw malformed();
  // family_id is canonicalized by the API; do not discard a canonical replacement here.
  const kept=orderedTrials(rows.filter(t=>inTrialScope(me,t,own)&&(!q.teacher_id||q.teacher_id===t.teacher_id)&&(!q.status||q.status===t.status)&&(!q.waiting_group_link||t.waiting_group_link)&&t.cairo.date>=q.from&&t.cairo.date<q.to));
  return newest?kept.reverse():kept;
}
export async function getTrial(me:Me,id:string,own:Teacher|null,signal:AbortSignal):Promise<Trial>{
  if(!readTrials(me)||(permissionScope(me,'trials.read')==='own'&&(!own||own.user_id!==me.user.id)))throw denied();
  if(!nonempty(id))throw invalid();
  const t=parseEnvelope(await api<unknown>('GET',path(id),undefined,signal),me);
  if(t.id!==id||!inTrialScope(me,t,own))throw notFound();
  return t;
}
export async function bookingFamilies(me:Me,cursor:string|undefined,signal:AbortSignal,name?:string):Promise<{families:FamilyChoice[];next_cursor:string|null}>{
  if(!canBook(me))throw denied();
  const data=await listFamilies(me,{stage:'',phone:'',...(name?{name}:{}),cursor},signal);
  if(!Array.isArray(data.families)||!(data.next_cursor===null||nonempty(data.next_cursor)))throw malformed();
  const rows=data.families.map(f=>{if(!isRecord(f)||!nonempty(f.id)||!nonempty(f.assignee_id)||!(f.parent_name===null||typeof f.parent_name==='string'))throw malformed();return {id:f.id,assignee_id:f.assignee_id,parent_name:f.parent_name};});
  if(duplicate(rows))throw malformed();
  return {families:rows.filter(f=>inFamilyScope(me,f)),next_cursor:data.next_cursor};
}
export async function bookingFamily(me:Me,id:string,signal:AbortSignal):Promise<BookingFamily>{
  if(!canReadTrialFamily(me))throw denied();
  if(!nonempty(id))throw invalid();
  const {family:f,children}=await getFamily(me,id,signal);
  if(!isRecord(f)||!nonempty(f.id)||!nonempty(f.assignee_id)||!(f.parent_name===null||typeof f.parent_name==='string')||!(f.timezone===null||isIanaZone(f.timezone))||!nullableTime(f.deleted_at)||!nullableId(f.merged_into_id)||!nullableTime(f.anonymized_at)||typeof f.contact_opt_out!=='boolean'||!Array.isArray(children))throw malformed();
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const kids=children.map(c=>{if(!isRecord(c)||!nonempty(c.id)||!(nonempty(c.name)||me.user.role==='marketing'&&c.name===null))throw malformed();return {id:c.id,name:typeof c.name==='string'?c.name:'مش متاح'};});
  if(duplicate(kids))throw malformed();
  let stage=f.stage_key;
  if(!f.deleted_at&&!f.merged_into_id&&!f.anonymized_at){const h=await getHistory(me,id,signal);if(h.family_id!==id||!h.current||!(STAGE_KEYS as readonly string[]).includes(h.current.stage_key))throw malformed();stage=h.current.stage_key;}
  return {id:f.id,assignee_id:f.assignee_id,parent_name:f.parent_name,timezone:f.timezone,stage_key:stage,deleted_at:f.deleted_at,merged_into_id:f.merged_into_id,anonymized_at:f.anonymized_at,contact_opt_out:f.contact_opt_out,children:kids};
}
function parseWindow(v:unknown):Window {
  if(!isRecord(v)||!isInstant(v.starts_at)||!isInstant(v.ends_at)||v.starts_at>=v.ends_at||!validSide(v.cairo)||v.cairo.tz!==CAIRO_TZ||!(v.client===null||validSide(v.client)))throw malformed();
  return {starts_at:v.starts_at,ends_at:v.ends_at,cairo:v.cairo,client:v.client};
}
export async function getSlots(me:Me,q:SlotQuery,own:Teacher|null,family:BookingFamily|null,signal:AbortSignal):Promise<SlotResult>{
  if(!readTrials(me)||!inTrialScope(me,q,own))throw denied();
  if(!validSlotQuery(q))throw invalid();
  if(q.family_id!==undefined&&(!family||family.id!==q.family_id||!canReadTrialFamily(me)||!inFamilyScope(me,family)))throw denied();
  const p=new URLSearchParams({teacher_id:q.teacher_id,from:q.from,days:String(q.days),duration_min:String(q.duration_min)});
  if(q.family_id!==undefined)p.set('family_id',q.family_id);
  if(q.client_tz!==undefined)p.set('client_tz',q.client_tz);
  const v=await api<unknown>('GET','/trials/slots?'+p,undefined,signal);
  if(!isRecord(v)||v.teacher_id!==q.teacher_id||typeof v.bookable!=='boolean'||!(v.client_tz===null||isIanaZone(v.client_tz))||!Array.isArray(v.slots))throw malformed();
  if(q.client_tz!==undefined&&v.client_tz!==q.client_tz)throw malformed();
  if(!v.bookable){if(v.slots.length!==0)throw malformed();return {teacher_id:q.teacher_id,duration_min:null,bookable:false,client_tz:v.client_tz,slots:[]};}
  if(v.duration_min!==q.duration_min)throw malformed();
  const rows=v.slots.map(parseWindow);
  if(new Set(rows.map(w=>w.starts_at+'|'+w.ends_at)).size!==rows.length||rows.some(w=>Date.parse(w.ends_at)-Date.parse(w.starts_at)<q.duration_min*60_000||(w.client?.tz??null)!==v.client_tz))throw malformed();
  return {teacher_id:q.teacher_id,duration_min:q.duration_min,bookable:true,client_tz:v.client_tz,slots:orderedWindows(rows)};
}
export async function bookTrial(me:Me,family:BookingFamily,childId:string,selection:Selection,teacher:Teacher,signal:AbortSignal,now=new Date()):Promise<Trial>{
  if(!canBook(me)||!inFamilyScope(me,family)||!inTeacherScope(me,teacher))throw denied();
  if(!teacher.active||!teacher.user_id||teacher.id!==selection.query.teacher_id)throw invalid();
  const b=bookingBody(family,childId,selection,now);
  if(!b)throw invalid();
  const t=parseEnvelope(await api<unknown>('POST','/trials',b,signal),me);
  if(t.child_id!==b.child_id||t.family_id!==family.id||t.teacher_id!==b.teacher_id||t.starts_at!==b.starts_at||t.duration_min!==b.duration_min||t.status!=='booked'||t.rescheduled_from_id!==null)throw malformed();
  return t;
}
export async function rebookTrial(me:Me,old:Trial,own:Teacher|null,known:readonly Trial[],family:BookingFamily|null,selection:Selection,teacher:Teacher,signal:AbortSignal,now=new Date()):Promise<Trial>{
  if(!canRebook(me,old,own,known,family)||!inTeacherScope(me,teacher))throw denied();
  if(!nonempty(old.id)||!isInstant(old.updated_at)||!teacher.active||!teacher.user_id||teacher.id!==selection.query.teacher_id)throw invalid();
  if(selection.query.family_id!==undefined&&(!family||family.id!==old.family_id||selection.query.family_id!==old.family_id||!inFamilyScope(me,family)))throw denied();
  const p=placement(selection,now);
  if(!p)throw invalid();
  const b={...p,expected_updated_at:old.updated_at};
  const t=parseEnvelope(await api<unknown>('POST',path(old.id)+'/rebook',b,signal),me);
  if(t.id===old.id||t.rescheduled_from_id!==old.id||t.child_id!==old.child_id||t.family_id!==old.family_id||t.teacher_id!==p.teacher_id||t.starts_at!==p.starts_at||t.duration_min!==p.duration_min||t.status!=='booked')throw malformed();
  return t;
}
export async function changeTrial(me:Me,old:Trial,own:Teacher|null,a:Action,signal:AbortSignal,now=new Date()):Promise<Trial>{
  if(!canAct(me,old,own,a.kind,now))throw denied();
  const b=actionBody(old,a);
  if(!b)throw invalid();
  const t=parseEnvelope(await api<unknown>('POST',path(old.id)+'/'+a.kind,b,signal),me);
  if(t.id!==old.id||!inTrialScope(me,t,own)||t.child_id!==old.child_id||t.family_id!==old.family_id||t.teacher_id!==old.teacher_id||t.starts_at!==old.starts_at||t.duration_min!==old.duration_min||t.rescheduled_from_id!==old.rescheduled_from_id)throw malformed();
  if(a.kind==='attendance'?t.status!==a.status:a.kind==='cancel'?t.status!=='cancelled':t.status!==old.status)throw malformed();
  if(a.kind==='group'&&((a.group_link_sent===true&&!t.group_link_sent_at)||(a.group_joined===true&&(!t.group_joined_at||!t.group_link_sent_at))))throw malformed();
  if(a.kind==='offer'&&!t.offer_sent_at)throw malformed();
  if(a.kind==='report'&&(!t.report||t.report.level_key!==a.level_key||t.report.plan!==a.plan.trim()||t.report.lessons_per_week!==a.lessons_per_week))throw malformed();
  return t;
}

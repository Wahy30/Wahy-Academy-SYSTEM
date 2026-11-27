// Read-only pilot planner. Tasks owns persistence, assignment and final commit guards.
import type { TaskTypeKey,TaskScope } from '../../contracts/types';
import { addDays,cairoToday,CAIRO_TZ,zonedToUtc } from '../../shared/time';
import { TEACHER_LOGIN_ALLOWED_SQL } from '../teachers/queries';
import { readProgressSettings,validateProgressSettings,type ProgressSettings } from './progress-report-settings';
import { fields,invalid,monthKey,nextMonth,reportId } from './progress-report-validation';
import type { ProgressStatus } from './progress-report-queries';

interface Candidate {subscription_id:string;family_id:string;teacher_id:string;teacher_user_id:string|null;reviewer_id:string|null;eligible:number;contact_opt_out:number;report_id:string|null;report_status:ProgressStatus|null;current_version:number|null;report_revision:number|null;cycle:number}
export interface ProgressTaskIntent {scope:TaskScope;typeKey:TaskTypeKey;familyId:string;teacherId:string;subscriptionId:string;assigneeId:string|null;dedupeKey:string;dueAt:string;contact:boolean;month:string;reportId:string|null;reportVersion:number|null;reportRevision:number|null}
export interface ProgressTaskSettlement {dedupeKey:string;action:'complete'|'cancel';reason:'submitted'|'sent'|'ineligible'|'opt_out';subscriptionId:string;month:string;reportId:string|null;reportRevision:number|null}
export interface ProgressPlan {month:string;fill_opens_at:string;fill_due_at:string;send_due_at:string;scanned:number;next_cursor:string|null;create:ProgressTaskIntent[];settle:ProgressTaskSettlement[]}
const MAX_BATCH=25;
export function progressDeadlines(month:string,settings:ProgressSettings){
  validateProgressSettings(settings);
  const next=nextMonth(monthKey(month))+'-01',at=(day:string)=>zonedToUtc(day,'00:00',CAIRO_TZ).toISOString();
  return {fill_opens_at:at(addDays(next,-settings.fillDays)),fill_due_at:at(next),send_due_at:at(addDays(next,settings.sendDays))};
}
export function progressTaskKeys(c:Pick<Candidate,'subscription_id'|'report_id'|'current_version'|'cycle'>,month:string){
  const key=c.subscription_id+':'+month+':'+c.cycle;
  return {fill:'progress_report_fill:'+key,send:c.report_id===null?null:'progress_report_send:'+c.report_id+':'+c.current_version,escalation:'progress_report_escalation:'+key};
}
const CANDIDATES="SELECT s.id AS subscription_id,s.family_id,s.teacher_id,t.user_id AS teacher_user_id,CASE WHEN a.active=1 AND a.deleted_at IS NULL AND a.role IN ('owner','admin','sales','coordinator') THEN a.id ELSE NULL END AS reviewer_id,f.contact_opt_out,r.id AS report_id,r.status AS report_status,r.current_version,r.revision AS report_revision,"+
  "COALESCE((SELECT MAX(h.version) FROM progress_report_versions h WHERE h.report_id=r.id AND h.version<=r.current_version AND h.correction_reason_key IS NOT NULL),0) AS cycle,"+
  "CASE WHEN s.status='active' AND (s.end_date IS NULL OR s.end_date>?1) AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL AND c.deleted_at IS NULL AND c.family_id=s.family_id AND t.active=1 AND t.deleted_at IS NULL AND u.active=1 AND u.role='teacher' AND u.deleted_at IS NULL AND "+TEACHER_LOGIN_ALLOWED_SQL+
  " AND (r.id IS NULL OR (r.family_id=s.family_id AND r.teacher_id=s.teacher_id AND r.child_id=s.child_id AND r.deleted_at IS NULL AND v.id IS NOT NULL)) THEN 1 ELSE 0 END AS eligible "+
  "FROM subscriptions s JOIN families f ON f.id=s.family_id JOIN children c ON c.id=s.child_id JOIN teachers t ON t.id=s.teacher_id LEFT JOIN users u ON u.id=t.user_id LEFT JOIN users a ON a.id=f.assignee_id LEFT JOIN progress_reports r ON r.subscription_id=s.id AND r.month=?2 LEFT JOIN progress_report_versions v ON v.report_id=r.id AND v.version=r.current_version AND v.family_id=r.family_id AND v.subscription_id=s.id AND v.month=r.month AND v.deleted_at IS NULL "+
  "WHERE s.deleted_at IS NULL AND s.start_date<=?1 AND s.start_date<?3 AND (s.end_date IS NULL OR s.end_date>?4) AND s.id>?5 ORDER BY s.id LIMIT ?6";
export async function planMonthlyProgressBatch(db:D1Database,now:Date,input:unknown):Promise<ProgressPlan>{
  if(!Number.isFinite(now.getTime()))return invalid('invalid progress plan time');
  const v=fields(input,['month','after','limit']),month=monthKey(v.month),today=cairoToday(now),after=v.after===null||v.after===undefined?'':reportId(v.after),limit=v.limit===undefined?MAX_BATCH:v.limit;
  if(month>today.slice(0,7)||typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>MAX_BATCH)return invalid('invalid progress plan page');
  const settings=await readProgressSettings(db),deadlines=progressDeadlines(month,settings),at=now.toISOString();
  const candidates=(await db.prepare(CANDIDATES).bind(today,month,nextMonth(month)+'-01',month+'-01',after,limit+1).all<Candidate>()).results;
  const page=candidates.slice(0,limit),keys=page.flatMap(c=>{const k=progressTaskKeys(c,month);return [k.fill,k.escalation,...(k.send?[k.send]:[])];});
  const existing=keys.length?(await db.prepare('SELECT dedupe_key,status FROM tasks WHERE dedupe_key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(keys)).all<{dedupe_key:string;status:string}>()).results:[];
  const known=new Map(existing.map(t=>[t.dedupe_key,t.status])),create:ProgressTaskIntent[]=[],settle:ProgressTaskSettlement[]=[];
  for(const c of page){
    const k=progressTaskKeys(c,month);
    const add=(typeKey:TaskTypeKey,dedupeKey:string,dueAt:string,scope:TaskScope,assigneeId:string|null,contact:boolean)=>{
      if(!known.has(dedupeKey))create.push({scope,typeKey,familyId:c.family_id,teacherId:c.teacher_id,subscriptionId:c.subscription_id,assigneeId,dedupeKey,dueAt,contact,month,reportId:c.report_id,reportVersion:c.current_version,reportRevision:c.report_revision});
    };
    const close=(dedupeKey:string|null,action:ProgressTaskSettlement['action'],reason:ProgressTaskSettlement['reason'])=>{
      if(dedupeKey!==null&&known.get(dedupeKey)==='open')settle.push({dedupeKey,action,reason,subscriptionId:c.subscription_id,month,reportId:c.report_id,reportRevision:c.report_revision});
    };
    if(c.eligible!==1||!c.teacher_user_id){close(k.fill,'cancel','ineligible');close(k.send,'cancel','ineligible');close(k.escalation,'cancel','ineligible');continue;}
    if(c.report_status===null||c.report_status==='draft'){
      if(at>=deadlines.fill_opens_at)add('progress_report_fill',k.fill,deadlines.fill_due_at,'teacher',c.teacher_user_id,false);
    }else close(k.fill,'complete','submitted');
    if(c.report_status==='sent'){close(k.send,'complete','sent');close(k.escalation,'complete','sent');continue;}
    if(c.contact_opt_out!==0){close(k.send,'cancel','opt_out');close(k.escalation,'cancel','opt_out');continue;}
    if(k.send&&(c.report_status==='submitted'||c.report_status==='reviewed'))add('progress_report_send',k.send,deadlines.send_due_at,'family',c.reviewer_id,true);
    if(at>=deadlines.send_due_at)add('escalation',k.escalation,deadlines.send_due_at,'family',null,false);
  }
  return {month,...deadlines,scanned:page.length,next_cursor:candidates.length>limit?page[page.length-1]!.subscription_id:null,create,settle};
}

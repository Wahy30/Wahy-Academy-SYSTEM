import { ApiError } from '../../contracts/api';
import type { Permission } from '../../contracts/permissions';
import { scopeFor } from '../../contracts/permissions';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import { BOOKABLE_TEACHER_SQL,OWN_ACTIVE_TEACHER_SQL,TEACHER_LOGIN_ALLOWED_SQL } from '../teachers/queries';
import type { Ctx } from './booking';
import { conflict,invalid,fields,reportId,monthKey,nextMonth,revision,parseContent,requireComplete,correctionReason,type CorrectionReason,type ProgressContent } from './progress-report-validation';
import { readProgressSettings,PROGRESS_SETTINGS } from './progress-report-settings';
import { contentOf,currentProgress,reportVersions,ELIGIBLE_PROGRESS_SQL,PROGRESS_REVISION_SQL,type ProgressPointer,type ProgressRow,type ProgressSubscription } from './progress-report-queries';

const forbidden=():never=>{throw new ApiError('forbidden','progress report access denied');};
const missing=():never=>{throw new ApiError('not_found','progress report not found');};
type ProgressPermission=Extract<Permission,'progressReports.read'|'progressReports.write'|'progressReports.review'>;
const ACTOR_SQL='SELECT 1 FROM users u WHERE u.id=?1 AND u.role=?2 AND u.active=1 AND u.deleted_at IS NULL AND '+TEACHER_LOGIN_ALLOWED_SQL;
export async function reportActor(ctx:Ctx,permission:ProgressPermission,write=false){
  const p=ctx.auth.principal;if(p.kind!=='user'||ctx.auth.permission!==permission||scopeFor(p.role,permission)!==ctx.auth.scope||ctx.tx.actor!=='user:'+p.userId)return forbidden();
  if(!await ctx.db.prepare(ACTOR_SQL).bind(p.userId,p.role).first())return forbidden();
  if(write){if(ctx.tx.pending!==0)return conflict('fresh progress report transaction required');ctx.tx.assert(ACTOR_SQL,[p.userId,p.role]);}
  return p;
}
async function assertTeacherScope(ctx:Ctx,teacherId:string,write:boolean):Promise<void>{
  const p=ctx.auth.principal;if(ctx.auth.scope==='all')return;
  if(ctx.auth.scope!=='own'||p.kind!=='user'||p.role!=='teacher')return forbidden();
  if(!await ctx.db.prepare(OWN_ACTIVE_TEACHER_SQL).bind(teacherId,p.userId).first()||!await ctx.db.prepare(BOOKABLE_TEACHER_SQL).bind(teacherId).first())return missing();
  if(write){ctx.tx.assert(OWN_ACTIVE_TEACHER_SQL,[teacherId,p.userId]);ctx.tx.assert(BOOKABLE_TEACHER_SQL,[teacherId]);}
}
export async function scopedProgress(ctx:Ctx,id:unknown,write=false):Promise<ProgressRow>{
  const r=await currentProgress(ctx.db,reportId(id),ctx.auth);if(!r)return missing();
  await assertTeacherScope(ctx,r.teacher_id,write);return r;
}
export async function guardProgressEligibility(ctx:Ctx,s:ProgressSubscription,month:string):Promise<void>{
  const today=cairoToday(ctx.now);if(month>today.slice(0,7))return invalid('future report month');
  const args=[s.id,s.family_id,s.child_id,s.teacher_id,today,nextMonth(month)+'-01',month+'-01'];
  if(!await ctx.db.prepare(ELIGIBLE_PROGRESS_SQL).bind(...args).first()||!await ctx.db.prepare(BOOKABLE_TEACHER_SQL).bind(s.teacher_id).first())return conflict('subscription is not eligible for a report');
  ctx.tx.assert(ELIGIBLE_PROGRESS_SQL,args);ctx.tx.assert(BOOKABLE_TEACHER_SQL,[s.teacher_id]);
}
export async function guardExistingProgress(ctx:Ctx,r:ProgressRow,expected:unknown):Promise<void>{
  if(revision(expected)!==r.revision||r.revision>=Number.MAX_SAFE_INTEGER)return conflict('progress report changed; reload');
  ctx.tx.assert(PROGRESS_REVISION_SQL,[r.id,r.revision,r.current_version,r.status,r.family_id]);
  await guardProgressEligibility(ctx,{id:r.subscription_id,family_id:r.family_id,child_id:r.child_id,teacher_id:r.teacher_id},r.month);
}
export async function commitProgress(ctx:Ctx):Promise<void>{
  try{await ctx.tx.commit();}catch(e){if(/family_closed|family_anonymized|progress_report_conflict|progress report versions append-only|UNIQUE constraint failed: progress_report/i.test(String(e)))return conflict('progress report changed; reload');throw e;}
}
function view(r:ProgressRow){
  const {memorized_from,memorized_to,report_level_key,rating,surah_completed,teacher_notes,...meta}=r;
  return {...meta,content:contentOf(r)};
}
async function saved(ctx:Ctx,id:string){return view(await scopedProgress(ctx,id));}
function stageVersion(ctx:Ctx,r:{id:string;subscription_id:string;family_id:string;month:string},version:number,content:ProgressContent,reason:CorrectionReason|null){
  const id=ulid(),at=ctx.now.toISOString();
  ctx.tx.run('INSERT INTO progress_report_versions(id,report_id,subscription_id,family_id,month,version,memorized_from,memorized_to,report_level_key,rating,surah_completed,teacher_notes,correction_reason_key,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?14)',[id,r.id,r.subscription_id,r.family_id,r.month,version,content.memorized_from,content.memorized_to,content.report_level_key,content.rating,content.surah_completed===null?null:Number(content.surah_completed),content.teacher_notes,reason,at,ctx.tx.actor],{entity:'progress_report_versions',entityId:id,action:'create',after:{report_id:r.id,version,correction_reason_key:reason}});
}
export async function createProgressDraft(ctx:Ctx,input:unknown){
  await reportActor(ctx,'progressReports.write',true);const v=fields(input,['subscription_id','month','content']),subscriptionId=reportId(v.subscription_id),month=monthKey(v.month),content=parseContent(v.content);
  const s=await ctx.db.prepare('SELECT id,family_id,child_id,teacher_id FROM subscriptions WHERE id=?1 AND deleted_at IS NULL').bind(subscriptionId).first<ProgressSubscription>();if(!s)return missing();
  await assertTeacherScope(ctx,s.teacher_id,true);await guardProgressEligibility(ctx,s,month);
  const noExisting='SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM progress_reports WHERE subscription_id=?1 AND month=?2)';
  if(!await ctx.db.prepare(noExisting).bind(s.id,month).first())return conflict('progress report already exists');
  ctx.tx.assert(noExisting,[s.id,month]);const id=ulid(),at=ctx.now.toISOString(),r={id,subscription_id:s.id,family_id:s.family_id,month};
  stageVersion(ctx,r,1,content,null);
  ctx.tx.run("INSERT INTO progress_reports(id,subscription_id,family_id,child_id,teacher_id,month,current_version,revision,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,1,1,'draft',?7,?8,?7)",[id,s.id,s.family_id,s.child_id,s.teacher_id,month,at,ctx.tx.actor],{entity:'progress_reports',entityId:id,action:'create',after:{subscription_id:s.id,month,version:1,revision:1,status:'draft'}});
  await commitProgress(ctx);return saved(ctx,id);
}
export async function reviseProgressDraft(ctx:Ctx,id:unknown,input:unknown){
  const actor=await reportActor(ctx,'progressReports.write',true),v=fields(input,['expected_revision','content','correction_reason_key']),r=await scopedProgress(ctx,id,true);
  await guardExistingProgress(ctx,r,v.expected_revision);let reason:CorrectionReason|null=null;
  if(r.status==='sent'){
    if(actor.role!=='owner'&&actor.role!=='admin')return forbidden();
    reason=correctionReason(v.correction_reason_key);
    if((await readProgressSettings(ctx.db)).corrections!=='enabled')return conflict('report corrections disabled');
    ctx.tx.assert("SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key=?1 AND deleted_at IS NULL AND CASE WHEN json_valid(value_json) THEN json_extract(value_json,'$') IS NOT 'enabled' ELSE 1 END)",[PROGRESS_SETTINGS.corrections]);
  }else if(r.status!=='draft'||v.correction_reason_key!==undefined)return conflict('only a draft or an approved sent correction can be revised');
  if(r.current_version>=Number.MAX_SAFE_INTEGER)return conflict('report version exhausted');
  const version=r.current_version+1,at=ctx.now.toISOString();stageVersion(ctx,r,version,parseContent(v.content),reason);
  ctx.tx.run("UPDATE progress_reports SET current_version=?2,revision=revision+1,status='draft',submitted_at=NULL,reviewed_at=NULL,reviewed_by=NULL,sent_to_parent_at=NULL,sent_by=NULL,updated_at=?3 WHERE id=?1 AND revision=?4",[r.id,version,at,r.revision],{entity:'progress_reports',entityId:r.id,action:reason?'approve_correction':'revise',before:{version:r.current_version,revision:r.revision,status:r.status,submitted_at:r.submitted_at,reviewed_at:r.reviewed_at,reviewed_by:r.reviewed_by,sent_to_parent_at:r.sent_to_parent_at,sent_by:r.sent_by},after:{version,revision:r.revision+1,status:'draft',correction_reason_key:reason}});
  await commitProgress(ctx);return saved(ctx,r.id);
}
export async function submitProgressReport(ctx:Ctx,id:unknown,input:unknown){
  await reportActor(ctx,'progressReports.write',true);const v=fields(input,['expected_revision']),r=await scopedProgress(ctx,id,true);
  await guardExistingProgress(ctx,r,v.expected_revision);if(r.status!=='draft')return conflict('report is not a draft');requireComplete(parseContent(contentOf(r)));
  const at=ctx.now.toISOString();ctx.tx.run("UPDATE progress_reports SET status='submitted',revision=revision+1,submitted_at=?2,updated_at=?2 WHERE id=?1 AND revision=?3",[r.id,at,r.revision],{entity:'progress_reports',entityId:r.id,action:'submit',after:{version:r.current_version,revision:r.revision+1,status:'submitted',submitted_at:at}});
  ctx.tx.emit('progressReport.submitted',{reportId:r.id,subscriptionId:r.subscription_id});await commitProgress(ctx);return saved(ctx,r.id);
}
export async function reviewProgressReport(ctx:Ctx,id:unknown,input:unknown){
  const actor=await reportActor(ctx,'progressReports.review',true),v=fields(input,['expected_revision']),r=await scopedProgress(ctx,id,true);
  await guardExistingProgress(ctx,r,v.expected_revision);if(r.status!=='submitted')return conflict('report is not submitted');requireComplete(parseContent(contentOf(r)));
  const at=ctx.now.toISOString();ctx.tx.run("UPDATE progress_reports SET status='reviewed',revision=revision+1,reviewed_at=?2,reviewed_by=?3,updated_at=?2 WHERE id=?1 AND revision=?4",[r.id,at,actor.userId,r.revision],{entity:'progress_reports',entityId:r.id,action:'review',after:{version:r.current_version,revision:r.revision+1,status:'reviewed',reviewed_at:at,reviewed_by:actor.userId}});
  await commitProgress(ctx);return saved(ctx,r.id);
}
export async function readProgressReport(ctx:Ctx,id:unknown){await reportActor(ctx,'progressReports.read');return saved(ctx,reportId(id));}
export async function listProgressVersions(ctx:Ctx,id:unknown,input:unknown){
  await reportActor(ctx,'progressReports.read');const v=fields(input,['after','limit']),r:ProgressPointer=await scopedProgress(ctx,id);
  const after=v.after===undefined?0:v.after,limit=v.limit===undefined?25:v.limit;
  if(typeof after!=='number'||!Number.isSafeInteger(after)||after<0||typeof limit!=='number'||!Number.isSafeInteger(limit)||limit<1||limit>100)return invalid('invalid version page');
  const versions=await reportVersions(ctx.db,r,after,limit+1,ctx.auth),page=versions.slice(0,limit);
  return {versions:page,next_cursor:versions.length>limit?page[page.length-1]!.version:null};
}

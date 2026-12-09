// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// T11-03 / O16: delegated, revocable pilot proposal. TODO(owner): approve cadence and open-task policies; configure before production.
// ٩ ديسمبر ٢٠٢٦: سياسة اليوم اللي فات — الأسرة بترجع عند أحدث معلم وصلت له (قرار المالك)، مش تتخطاه للأبد.
import type { DailyHook, EventHandler, HandlerCtx, JobRunner } from '../../contracts/module';
import { addDays, CAIRO_TZ, isIsoDate, zonedToUtc } from '../../shared/time';
import { NO_RECORDED_PAYMENT_SQL } from '../billing/queries';
import { CANONICAL_FAMILY_SQL, canonicalFamilyId, FAMILY_AND_MERGED_SQL } from '../families/queries';
import { FINAL_CONVERSION_STAGES } from '../pipeline/keys';
import { NO_PREVIOUS_CONVERSION_SQL, PREPAYMENT_STAGE_SQL, PREPAYMENT_STAGES } from '../pipeline/queries';
import { CONTACTABLE_FAMILY_SQL, createTask, NO_OPEN_FAMILY_FOLLOWUP_SQL } from './service';

export const FOLLOWUP_DAYS=[1,3,7,14,30] as const;
export const FOLLOWUP_BATCH=5, FOLLOWUP_JOB='tasks.followupCadence';
type Day=(typeof FOLLOWUP_DAYS)[number];
const prefix=(day:Day)=>`followup_d${day}:`;
const key=(id:string,day:Day)=>prefix(day)+id;
const conversionStages=JSON.stringify(FINAL_CONVERSION_STAGES),prepaymentStages=JSON.stringify(PREPAYMENT_STAGES);
const ELIGIBLE_SQL=`${CONTACTABLE_FAMILY_SQL} AND EXISTS (${NO_PREVIOUS_CONVERSION_SQL}) AND EXISTS (${PREPAYMENT_STAGE_SQL}) AND EXISTS (${NO_RECORDED_PAYMENT_SQL})`;
const eligibilityArgs=(id:string)=>[id,conversionStages,prepaymentStages];
// Also protects the existing trial-reopen path against delayed events after actual payment.
export async function assertFollowupEligible(ctx:HandlerCtx,id:string):Promise<boolean>{
  const args=eligibilityArgs(id);if(!await ctx.env.DB.prepare(ELIGIBLE_SQL).bind(...args).first())return false;
  ctx.tx.assert(ELIGIBLE_SQL,args);return true;
}
const OPEN_AND_NEW_SQL=`${ELIGIBLE_SQL} AND created_at=?4 AND assignee_id IS ?5 AND EXISTS (${NO_OPEN_FAMILY_FOLLOWUP_SQL})
  AND NOT EXISTS (SELECT 1 FROM tasks WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND scope='family' AND type_key='followup' AND substr(dedupe_key,1,length(?6))=?6)`;
interface Candidate{id:string;created_at:string;assignee_id:string|null;day:Day}
/**
 * ٩ ديسمبر ٢٠٢٦ (قرار المالك): الأسرة بترجع للدورة عند أحدث معلم وصلت له، مش بتقف للأبد لما الإغلاق يتأخر.
 * `end` = بداية اليوم اللي بعد اليوم N قبل النهارده بتوقيت القاهرة — أي أسرة اتعملت قبله عدّى عليها المعلم N.
 * اللي بيمنع تكديس أكتر من متابعة مفتوحة هو NO_OPEN_FAMILY_FOLLOWUP_SQL — مش النافذة.
 */
function milestones(today:string){return FOLLOWUP_DAYS.map(day=>({day,end:zonedToUtc(addDays(today,-day+1),'00:00',CAIRO_TZ).toISOString()}));}
async function stagePage(ctx:HandlerCtx,today:string,after:string){
  const {env:{DB:db},tx,now}=ctx,dueAt=zonedToUtc(today,'00:00',CAIRO_TZ).toISOString();
  // أكبر معلم فات معاده للأسرة (١/٣/٧/١٤/٣٠) — لو اليوم ١ اتقفل متأخر، الأسرة بترجع عند ٣ أو ٧ مش بتختفي.
  const {results}=await db.prepare(`SELECT f.id,f.created_at,f.assignee_id,MAX(CAST(json_extract(w.value,'$.day') AS INTEGER)) AS day
    FROM json_each(?1) w JOIN families f ON f.created_at<json_extract(w.value,'$.end')
    WHERE f.id>?2 AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL AND f.contact_opt_out=0
    GROUP BY f.id ORDER BY f.id LIMIT ?3`).bind(JSON.stringify(milestones(today)),after,FOLLOWUP_BATCH+1).all<Candidate>();
  const page=results.slice(0,FOLLOWUP_BATCH);let processed=0;
  for(const f of page){
    const args=[...eligibilityArgs(f.id),f.created_at,f.assignee_id,prefix(f.day)];
    if(!await db.prepare(OPEN_AND_NEW_SQL).bind(...args).first())continue;
    tx.assert(OPEN_AND_NEW_SQL,args);
    if(await createTask(db,tx,{scope:'family',familyId:f.id,typeKey:'followup',suffix:`اليوم ${f.day}`,dueAt,assigneeId:f.assignee_id,dedupeKey:key(f.id,f.day),contact:true},now))processed++;
  }
  return {cursor:page[page.length-1]?.id??after,done:results.length<=FOLLOWUP_BATCH,processed};
}
const JOB_EXISTS="SELECT 1 FROM jobs WHERE type=?1 AND json_valid(payload_json)=1 AND json_extract(payload_json,'$.date')=?2";
export const followupDaily:DailyHook=async ctx=>{
  if(ctx.env.APP_ENV==='production')return; // O16: no new automatic production contact tasks before owner approval.
  const args=[FOLLOWUP_JOB,ctx.today];if(await ctx.env.DB.prepare(JOB_EXISTS).bind(...args).first())return;
  const page=await stagePage(ctx,ctx.today,'');if(page.done)return;
  ctx.tx.assert(`SELECT 1 WHERE NOT EXISTS (${JOB_EXISTS})`,args);
  ctx.tx.enqueueJob(FOLLOWUP_JOB,{date:ctx.today,after:page.cursor});
};
export const followupContinuation:JobRunner=async(job,ctx)=>{
  if(ctx.env.APP_ENV==='production')return {cursor:job.cursor,done:true,processed:0};
  const p=job.payload as {date?:unknown;after?:unknown}|null;
  if(!p||!isIsoDate(p.date)||typeof p.after!=='string'||!p.after)throw new Error('invalid follow-up job payload');
  return stagePage(ctx,p.date,job.cursor??p.after);
};
// Family-scope cancellation includes null/manual/legacy dedupe keys and untransferred merged ancestors.
async function cancelFamilyFollowups(ctx:HandlerCtx,id:string){
  const {env:{DB:db},tx,now}=ctx;
  if(!await db.prepare(CANONICAL_FAMILY_SQL).bind(id).first()){
    if(await canonicalFamilyId(db,id)!==id)throw new Error('follow-up family merged concurrently; retry');
    return;
  }
  tx.assert(CANONICAL_FAMILY_SQL,[id]);
  if(await db.prepare(NO_OPEN_FAMILY_FOLLOWUP_SQL).bind(id).first()){tx.assert(NO_OPEN_FAMILY_FOLLOWUP_SQL,[id]);return;}
  tx.assert(`SELECT 1 WHERE NOT EXISTS (${NO_OPEN_FAMILY_FOLLOWUP_SQL})`,[id]);
  tx.run(`UPDATE tasks SET status='cancelled',updated_at=?2 WHERE scope='family' AND family_id IN ${FAMILY_AND_MERGED_SQL} AND type_key='followup' AND status='open' AND deleted_at IS NULL`,[id,now.toISOString()],{entity:'tasks',entityId:id,action:'cancel',after:{family_id:id,reason:'payment_recorded',type_key:'followup'}});
}
// A previously paid family can acquire a new ancestry after its original payment event was processed.
const CONVERTED_SQL=`SELECT 1 WHERE NOT EXISTS (${NO_PREVIOUS_CONVERSION_SQL}) OR NOT EXISTS (${NO_RECORDED_PAYMENT_SQL})`;
export async function cancelConvertedFollowups(ctx:HandlerCtx,id:string){
  const args=[id,conversionStages];if(!await ctx.env.DB.prepare(CONVERTED_SQL).bind(...args).first())return;
  ctx.tx.assert(CONVERTED_SQL,args);await cancelFamilyFollowups(ctx,id);
}

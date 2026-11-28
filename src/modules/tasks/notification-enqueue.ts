// N2: bounded, unwired Tasks hook helper. Stages only queue/audit writes; runtime owns commit.
import type { HandlerCtx } from '../../contracts/module';
import { readConfigs } from '../../config/read';
import { ulid } from '../../shared/ulid';
import { planTrialReminders, REMINDER_SETTING_KEYS, type ReminderChannel, type ReminderFamily, type ReminderTrial } from './notification-planner';

export const REMINDER_BATCH_LIMIT=25;
interface Candidate extends ReminderTrial{f_id:string;contact_opt_out:number;f_deleted_at:string|null;merged_into_id:string|null;anonymized_at:string|null;timezone:string|null;language:string|null;available:number}
interface Existing{id:string;trial_id:string;dedupe_key:string;status:string;expires_at:string;updated_at:string;trial_status:string;trial_deleted_at:string|null;starts_at:string}
const channelSQL=(channel:ReminderChannel)=>channel==='whatsapp'
  ?"EXISTS(SELECT 1 FROM family_contacts c WHERE c.family_id=f.id AND c.deleted_at IS NULL AND c.phone_e164 IS NOT NULL AND c.has_whatsapp=1)"
  :"(f.email IS NOT NULL AND length(trim(f.email))>0)";
const selected= "(SELECT value FROM json_each(?1))";
/** Explicit channel and bounded trial IDs chosen by the future hook; no automatic multi-channel fan-out.
 * Caller must include active-queue trial IDs (even cancelled/expired) for reconciliation, plus future booked candidates.
 * Return structured skip codes only; caller may aggregate them without logging personal data.
 */
export async function stageTrialReminderBatch(ctx:HandlerCtx,trialIds:readonly string[],channel:ReminderChannel){
  const ids=[...new Set(trialIds)];
  if(ids.length>REMINDER_BATCH_LIMIT||!['whatsapp','email'].includes(channel))throw new RangeError('invalid reminder batch');
  const {env,tx,now}=ctx,db=env.DB,at=now.toISOString();
  if(!ids.length)return {rows:[],skipped:[],cancelled:0};
  const eligible=channelSQL(channel),json=JSON.stringify(ids);
  const settings=await readConfigs(db,REMINDER_SETTING_KEYS);
  const candidates=(await db.prepare(
    "SELECT t.id,t.family_id,t.starts_at,t.status,t.deleted_at,t.rescheduled_from_id,p.starts_at AS previous_starts_at,f.id AS f_id,f.contact_opt_out,f.deleted_at AS f_deleted_at,f.merged_into_id,f.anonymized_at,f.timezone,f.language,"+eligible+" AS available FROM trials t JOIN families f ON f.id=t.family_id LEFT JOIN trials p ON p.id=t.rescheduled_from_id WHERE t.id IN "+selected+" ORDER BY t.id"
  ).bind(json).all<Candidate>()).results;
  const reconcileIds=JSON.stringify([...new Set([...ids,...candidates.flatMap(t=>t.rescheduled_from_id?[t.rescheduled_from_id]:[])])]);
  const existing=(await db.prepare("SELECT q.id,q.trial_id,q.dedupe_key,q.status,q.expires_at,q.updated_at,t.status AS trial_status,t.deleted_at AS trial_deleted_at,t.starts_at FROM notification_queue q JOIN trials t ON t.id=q.trial_id WHERE q.trial_id IN "+selected+" ORDER BY q.id").bind(reconcileIds).all<Existing>()).results;
  let cancelled=0;
  for(const q of existing){
    if(q.status!=='pending'&&q.status!=='leased')continue;
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // The planner stores the observed trial start as expiry; either direction of drift invalidates the intent.
    if(q.trial_status==='booked'&&q.trial_deleted_at===null&&q.starts_at>at&&q.expires_at>at&&q.expires_at===q.starts_at)continue;
    // N1 intent is immutable. Cancel old/closed/expired intent; never retarget it to a new trial ID.
    tx.assert("SELECT 1 FROM notification_queue q JOIN trials t ON t.id=q.trial_id WHERE q.id=?1 AND q.status=?2 AND q.updated_at=?3 AND (t.status<>'booked' OR t.deleted_at IS NOT NULL OR t.starts_at<=?4 OR q.expires_at<=?4 OR q.expires_at<>t.starts_at)",[q.id,q.status,q.updated_at,at]);
    tx.run("UPDATE notification_queue SET status='cancelled',lease_until=NULL,lease_token=NULL,updated_at=?2 WHERE id=?1 AND status IN ('pending','leased')",[q.id,at],{entity:'notification_queue',entityId:q.id,action:'cancel',after:{reason:'trial_no_longer_current'}});
    cancelled++;
  }
  const families:ReminderFamily[]=candidates.map(t=>({id:t.f_id,contact_opt_out:t.contact_opt_out,deleted_at:t.f_deleted_at,merged_into_id:t.merged_into_id,anonymized_at:t.anonymized_at,timezone:t.timezone,language:t.language,channels:t.available===1?[channel]:[]}));
  const plan=planTrialReminders(candidates,families,now,settings,existing.map(q=>q.dedupe_key));
  const byTrial=new Map(candidates.map(t=>[t.id,t]));
  for(const row of plan.rows){
    const t=byTrial.get(row.trial_id)!;
    // Same raw facts at commit, including replacement predecessor and contact availability; no destination selected or persisted.
    tx.assert("SELECT 1 FROM trials t JOIN families f ON f.id=t.family_id LEFT JOIN trials p ON p.id=t.rescheduled_from_id WHERE t.id=?1 AND t.family_id=?2 AND t.starts_at=?3 AND t.status='booked' AND t.deleted_at IS NULL AND t.rescheduled_from_id IS ?4 AND p.starts_at IS ?5 AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL AND f.contact_opt_out=0 AND f.timezone IS ?6 AND f.language IS ?7 AND "+eligible,[t.id,t.family_id,t.starts_at,t.rescheduled_from_id,t.previous_starts_at,t.timezone,t.language]);
    tx.assert('SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM notification_queue WHERE dedupe_key=?1)',[row.dedupe_key]);
    const id=ulid();
    tx.run("INSERT INTO notification_queue(id,family_id,trial_id,kind,channel,template_key,language,dedupe_key,scheduled_at,expires_at,status,attempts,next_attempt_at,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'pending',0,?9,?11,?12,?11)",[id,row.family_id,row.trial_id,row.kind,row.channel,row.template_key,row.language,row.dedupe_key,row.scheduled_at,row.expires_at,at,tx.actor],{entity:'notification_queue',entityId:id,action:'create',after:{trial_id:row.trial_id,family_id:row.family_id,kind:row.kind,channel:row.channel,scheduled_at:row.scheduled_at}});
  }
  return {...plan,cancelled};
}

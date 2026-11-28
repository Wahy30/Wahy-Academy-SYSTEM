// N3: no provider, network or credentials. A runtime-owned transaction runner commits each phase.
import { ApiError } from '../../contracts/api';
import type { HandlerTx } from '../../contracts/module';
import { readConfigs } from '../../config/read';
import { isIanaZone, utcToZoned } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import { quiet, type ReminderChannel, type ReminderKind } from './notification-planner';

export interface DeliveryIntent{readonly id:string;readonly family_id:string;readonly trial_id:string;readonly kind:ReminderKind;readonly channel:ReminderChannel;readonly template_key:ReminderKind;readonly language:'ar'|'en';readonly dedupe_key:string;readonly scheduled_at:string;readonly expires_at:string}
export type DeliveryResult={status:'accepted';external_id:string}|{status:'retryable'|'permanent'|'unavailable'};
/** Same dedupe_key MUST replay accepted results without another provider acceptance, including after crash.
 * Only opaque ULID references leave the adapter; real integration/consent/reconciliation belongs to Claude Code.
 */
export interface NotificationAdapter{send(intent:DeliveryIntent):Promise<DeliveryResult>}
export interface DrainContext{db:D1Database;now:()=>Date;transact:(at:Date,stage:(tx:HandlerTx)=>Promise<void>)=>Promise<void>}
export const DELIVERY_BATCH_LIMIT=25,LEASE_MS=2*60_000,MAX_BACKOFF_MINUTES=60;
const KEYS=['notifications.max_send_attempts','notifications.retry_backoff_base_minutes','notifications.quiet_hours_start','notifications.quiet_hours_end'] as const;
type Policy=Awaited<ReturnType<typeof policy>>;
const policy=(db:D1Database)=>readConfigs(db,KEYS);
type Status='pending'|'leased'|'sent'|'cancelled'|'dead_letter';
type Outcome='sent'|'retry'|'dead_letter'|'cancelled'|'recovered'|'lost';
type Code='trial_unavailable'|'expired'|'family_unavailable'|'opt_out'|'channel_unavailable'|'language_unavailable'|'timezone_unavailable'|'invalid_quiet_hours'|'quiet_hours'|'lease_expired'|'attempts_exhausted'|'adapter_retryable'|'adapter_permanent'|'adapter_unavailable'|'adapter_exception'|'adapter_invalid_result'|'acceptance_unrecorded';
interface QueueRow extends Omit<DeliveryIntent,'language'>{language:string|null;status:Status;attempts:number;next_attempt_at:string;lease_token:string|null;lease_until:string|null;updated_at:string;last_error_code:string|null;
  t_family:string;t_status:string;t_deleted:string|null;t_start:string;f_deleted:string|null;f_merged:string|null;f_erased:string|null;opt_out:number;tz:string|null;f_language:string|null;available:number}
const DETAIL="SELECT q.*,t.family_id AS t_family,t.status AS t_status,t.deleted_at AS t_deleted,t.starts_at AS t_start,f.deleted_at AS f_deleted,f.merged_into_id AS f_merged,f.anonymized_at AS f_erased,f.contact_opt_out AS opt_out,f.timezone AS tz,f.language AS f_language,CASE q.channel WHEN 'whatsapp' THEN EXISTS(SELECT 1 FROM family_contacts c WHERE c.family_id=f.id AND c.deleted_at IS NULL AND c.phone_e164 IS NOT NULL AND c.has_whatsapp=1) WHEN 'email' THEN (f.email IS NOT NULL AND length(trim(f.email))>0) ELSE 0 END AS available FROM notification_queue q JOIN trials t ON t.id=q.trial_id JOIN families f ON f.id=q.family_id";
const load=(db:D1Database,id:string)=>db.prepare(DETAIL+' WHERE q.id=?1').bind(id).first<QueueRow>();
const max=(p:Policy)=>p['notifications.max_send_attempts'];
const closed=(q:QueueRow)=>q.f_deleted!==null||q.f_merged!==null||q.f_erased!==null||q.opt_out!==0;
function ineligible(q:QueueRow,at:Date,p:Policy):Code|null{
  const now=at.toISOString();
  if(q.t_status!=='booked'||q.t_deleted!==null||q.t_family!==q.family_id||q.expires_at>q.t_start)return 'trial_unavailable';
  if(q.t_start<=now||q.expires_at<=now)return 'expired';
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // A later trial start also invalidates the planner's immutable stored instant.
  if(q.expires_at!==q.t_start)return 'trial_unavailable';
  if(q.f_deleted!==null||q.f_merged!==null||q.f_erased!==null)return 'family_unavailable';
  if(q.opt_out!==0)return 'opt_out';
  if(q.available!==1)return 'channel_unavailable';
  if((q.language!=='ar'&&q.language!=='en')||q.language!==q.f_language)return 'language_unavailable';
  if(!isIanaZone(q.tz))return 'timezone_unavailable';
  const start=p['notifications.quiet_hours_start'],end=p['notifications.quiet_hours_end'];
  if(start===end)return 'invalid_quiet_hours';
  return quiet(Number(utcToZoned(at,q.tz).time.slice(0,2)),start,end)?'quiet_hours':null;
}
// All observed eligibility and lease facts are guarded atomically (including same-millisecond changes).
const SNAPSHOT_KEYS=['family_id','status','attempts','next_attempt_at','lease_token','lease_until','updated_at','last_error_code','t_family','t_status','t_deleted','t_start','f_deleted','f_merged','f_erased','opt_out','tz','f_language','available'] as const;
function guard(tx:HandlerTx,q:QueueRow){
  tx.assert('SELECT 1 FROM ('+DETAIL+' WHERE q.id=?1) x WHERE '+SNAPSHOT_KEYS.map((k,i)=>'x.'+k+' IS ?'+(i+2)).join(' AND '),[q.id,...SNAPSHOT_KEYS.map(k=>q[k])]);
}
async function transition(ctx:DrainContext,q:QueueRow,at:Date,status:Status,code:Code|null,options:{attempts?:number;next?:string;token?:string;until?:string;external?:string}={}){
  const stamp=at.toISOString(),attempts=options.attempts??q.attempts,next=options.next??q.next_attempt_at;
  try{
    await ctx.transact(at,async tx=>{
      guard(tx,q);
      tx.run("UPDATE notification_queue SET status=?2,attempts=?3,next_attempt_at=?4,lease_token=?5,lease_until=?6,external_id=?7,last_error_code=?8,updated_at=?9 WHERE id=?1",[q.id,status,attempts,next,options.token??null,options.until??null,options.external??null,code,stamp],
        {entity:'notification_queue',entityId:q.id,action:status==='leased'?'lease':status==='pending'?'requeue':status,before:{status:q.status,attempts:q.attempts},after:{status,attempts,reason_code:code}});
      if(status==='dead_letter'){
        const key='notification_dead_letter:'+q.id;
        if(!(await ctx.db.prepare('SELECT 1 FROM tasks WHERE dedupe_key=?1').bind(key).first())){
          tx.assert('SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM tasks WHERE dedupe_key=?1)',[key]);
          const id=ulid(at.getTime());
          // Existing system_alert scope and administration queue. No family association, destination or provider text.
          tx.run("INSERT INTO tasks(id,scope,type_key,title,due_at,assignee_id,status,dedupe_key,created_at,created_by,updated_at) VALUES(?1,'system','system_alert',?2,?3,'role:admin','open',?4,?3,?5,?3)",[id,key+':'+code,stamp,key,tx.actor],{entity:'tasks',entityId:id,action:'create',after:{type_key:'system_alert',notification_id:q.id,reason_code:code}});
        }
      }
    });return true;
  }catch(e){if(e instanceof ApiError&&e.code==='conflict')return false;throw e;}
}
const cancel=(ctx:DrainContext,q:QueueRow,at:Date,code:Code)=>transition(ctx,q,at,'cancelled',code);
const dead=(ctx:DrainContext,q:QueueRow,at:Date,code:Code)=>transition(ctx,q,at,'dead_letter',code);
const outcome=(ok:boolean,value:Outcome):Outcome=>ok?value:'lost';
const liveLease=(q:QueueRow|null,token:string,at:Date):q is QueueRow=>!!q&&q.status==='leased'&&q.lease_token===token&&q.lease_until!==null&&q.lease_until>at.toISOString();
const opaque=(v:unknown):v is string=>typeof v==='string'&&/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(v);
export function retryDelayMinutes(base:number,attempts:number){return Math.min(MAX_BACKOFF_MINUTES,base*2**(attempts-1));}
async function recover(ctx:DrainContext,q:QueueRow,at:Date,p:Policy):Promise<Outcome>{
  const reason=ineligible(q,at,p);
  if(reason)return outcome(await cancel(ctx,q,at,reason),'cancelled');
  if(q.attempts>=max(p))return outcome(await dead(ctx,q,at,'attempts_exhausted'),'dead_letter');
  return outcome(await transition(ctx,q,at,'pending','lease_expired',{next:at.toISOString()}),'recovered');
}
async function deliver(ctx:DrainContext,q:QueueRow,adapter:NotificationAdapter,p:Policy,at:Date):Promise<Outcome>{
  const reason=ineligible(q,at,p);
  if(reason)return outcome(await cancel(ctx,q,at,reason),'cancelled');
  // The attempt is counted at durable claim, not again when the result arrives. A lowered limit
  // may leave a pending row already exhausted; N1 requires pending -> leased -> dead_letter.
  const exhausted=q.attempts>=max(p),token=ulid(at.getTime());
  if(!await transition(ctx,q,at,'leased',null,{attempts:q.attempts+(exhausted?0:1),token,until:new Date(at.getTime()+LEASE_MS).toISOString()}))return 'lost';
  const beforeSend=ctx.now(),claimed=await load(ctx.db,q.id);
  if(!liveLease(claimed,token,beforeSend))return 'lost';
  const fresh=await policy(ctx.db),dispatchAt=ctx.now();
  if(!liveLease(claimed,token,dispatchAt))return 'lost';
  // Read again after the settings lookup, so no other await occurs before invoking the adapter.
  const current=await load(ctx.db,q.id),sendAt=ctx.now();
  if(!liveLease(current,token,sendAt))return 'lost';
  const blocked=ineligible(current,sendAt,fresh);
  if(blocked)return outcome(await cancel(ctx,current,sendAt,blocked),'cancelled');
  if(exhausted||current.attempts>max(fresh))return outcome(await dead(ctx,current,sendAt,'attempts_exhausted'),'dead_letter');
  const intent:DeliveryIntent={id:current.id,family_id:current.family_id,trial_id:current.trial_id,kind:current.kind,channel:current.channel,template_key:current.template_key,language:current.language as 'ar'|'en',dedupe_key:current.dedupe_key,scheduled_at:current.scheduled_at,expires_at:current.expires_at};
  let external:string|undefined,code:Code='adapter_invalid_result',permanent=false;
  try{
    const result=await adapter.send(Object.freeze(intent));
    if(result?.status==='accepted'&&opaque(result.external_id))external=result.external_id;
    else if(result?.status==='retryable')code='adapter_retryable';
    else if(result?.status==='unavailable')code='adapter_unavailable';
    else if(result?.status==='permanent'){code='adapter_permanent';permanent=true;}
  }catch{code='adapter_exception';} // Never persist or log exception messages or raw adapter payloads.
  const finishPolicy=await policy(ctx.db),latest=await load(ctx.db,q.id),finishedAt=ctx.now();
  if(!liveLease(latest,token,finishedAt))return 'lost';
  if(external){
    // N1 forbids sent writes on a closed/opted-out family. Never reopen a terminal row.
    if(closed(latest))return outcome(await cancel(ctx,latest,finishedAt,'acceptance_unrecorded'),'cancelled');
    return outcome(await transition(ctx,latest,finishedAt,'sent',null,{external}),'sent');
  }
  const nowBlocked=ineligible(latest,finishedAt,finishPolicy);
  if(nowBlocked)return outcome(await cancel(ctx,latest,finishedAt,nowBlocked),'cancelled');
  if(permanent||latest.attempts>=max(finishPolicy))return outcome(await dead(ctx,latest,finishedAt,permanent?code:'attempts_exhausted'),'dead_letter');
  const next=new Date(finishedAt.getTime()+retryDelayMinutes(finishPolicy['notifications.retry_backoff_base_minutes'],latest.attempts)*60_000).toISOString();
  return outcome(await transition(ctx,latest,finishedAt,'pending',code,{next}),'retry');
}
/** Each invocation considers at most limit rows; expired leases first, recovered rows wait for the next drain.
 * A conflict loses the claim without calling the adapter. A runtime-owned runner must use a fresh Tasks Tx per phase.
 */
export async function drain(ctx:DrainContext,adapter:NotificationAdapter,limit=DELIVERY_BATCH_LIMIT){
  if(!Number.isSafeInteger(limit)||limit<1||limit>DELIVERY_BATCH_LIMIT)throw new RangeError('invalid notification drain limit');
  const at=ctx.now().toISOString(),db=ctx.db;
  const expired=(await db.prepare("SELECT id FROM notification_queue WHERE status='leased' AND lease_until<=?1 ORDER BY lease_until,id LIMIT ?2").bind(at,limit).all<{id:string}>()).results;
  const remaining=limit-expired.length;
  const due=remaining?(await db.prepare("SELECT id FROM notification_queue WHERE status='pending' AND scheduled_at<=?1 AND next_attempt_at<=?1 ORDER BY next_attempt_at,id LIMIT ?2").bind(at,remaining).all<{id:string}>()).results:[];
  const results:Record<Outcome,number>={sent:0,retry:0,dead_letter:0,cancelled:0,recovered:0,lost:0};
  for(const candidate of [...expired.map(x=>({...x,recover:true})),...due.map(x=>({...x,recover:false}))]){
    const p=await policy(db),q=await load(db,candidate.id),now=ctx.now(),stamp=now.toISOString();
    if(!q||(candidate.recover?(q.status!=='leased'||q.lease_until===null||q.lease_until>stamp):(q.status!=='pending'||q.scheduled_at>stamp||q.next_attempt_at>stamp))){results.lost++;continue;}
    const result=candidate.recover?await recover(ctx,q,now,p):await deliver(ctx,q,adapter,p,now);
    results[result]++;
  }
  return results;
}

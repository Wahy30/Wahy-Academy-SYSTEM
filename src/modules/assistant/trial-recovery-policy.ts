import { ApiError } from '../../contracts/api';
import { TRIAL_STATUS_KEYS,type TrialStatus } from '../trials/keys';
import { WEEKLY_MIN } from './weekly-summary-policy';
export const RECOVERY_SETTINGS={enabled:'assistant.trial_recovery_enabled',windowDays:'assistant.trial_recovery_window_days'} as const;
export type RecoveryRaw=Record<keyof typeof RECOVERY_SETTINGS,string|null>;
export const RECOVERY_FLOOR=WEEKLY_MIN,DAY_MS=86400000;
export const RECOVERY_BUCKETS=['recovered','rebooked_upcoming','no_rebook','rebooked_not_recovered'] as const;
export type RecoveryBucket=(typeof RECOVERY_BUCKETS)[number];
export const recoveryConflict=():never=>{throw new ApiError('conflict','trial recovery unavailable');};
export const recoveryInvalid=():never=>{throw new ApiError('validation','invalid trial recovery input');};
function windowOf(v:unknown){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>90)return recoveryConflict();return v;}
export function recoveryConfig(raw:RecoveryRaw){try{const enabled:unknown=raw.enabled===null?false:JSON.parse(raw.enabled),windowDays=windowOf(raw.windowDays===null?14:JSON.parse(raw.windowDays));if(typeof enabled!=='boolean')return recoveryConflict();return {enabled,windowDays};}catch{return recoveryConflict();}}
export function recoveryInstant(v:unknown){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return recoveryInvalid();const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v)return recoveryInvalid();return n;}
const demo=(v:unknown):v is string=>typeof v==='string'&&/^demo_[a-z0-9_]{1,100}$/.test(v);
export type RecoveryFamily=Readonly<{id:string;deleted_at:string|null;anonymized_at:string|null;merged_into_id:string|null;contact_opt_out:0|1}>;
export type RecoveryTrial=Readonly<{id:string;family_id:string;child_id:string;starts_at:string;created_at:string;status:TrialStatus;rescheduled_from_id:string|null;deleted_at:string|null}>;
export type RecoveryRow=RecoveryTrial&{rebook_pending:0|1};
export type RecoveryProjection=Readonly<{from:string;asOf:string;families:readonly RecoveryFamily[];trials:readonly RecoveryRow[]}>;
function unique<T extends {id:string}>(rows:readonly T[],signature:(r:T)=>string){const m=new Map<string,T>();for(const r of rows){if(!demo(r.id))return recoveryConflict();const old=m.get(r.id);if(old){if(signature(old)!==signature(r))return recoveryConflict();}else m.set(r.id,r);}return m;}
const stamp=(v:string|null,now:number)=>{if(v!==null&&recoveryInstant(v)>now)return recoveryConflict();};
export function classifyRecovery(f:RecoveryProjection,windowDays:number):Map<string,RecoveryBucket>{
 const from=recoveryInstant(f.from),now=recoveryInstant(f.asOf),window=windowOf(windowDays)*DAY_MS;if(from>now||f.families.length>1000||f.trials.length>2000)return recoveryConflict();
 const families=unique(f.families,r=>JSON.stringify([r.deleted_at,r.anonymized_at,r.merged_into_id,r.contact_opt_out]));
 const trials=unique(f.trials,r=>JSON.stringify([r.family_id,r.child_id,r.starts_at,r.created_at,r.status,r.rescheduled_from_id,r.deleted_at,r.rebook_pending]));
 const next=new Map<string,RecoveryRow>();
 for(const x of families.values()){stamp(x.deleted_at,now);stamp(x.anonymized_at,now);if(x.contact_opt_out!==0&&x.contact_opt_out!==1||x.merged_into_id!==null&&(!demo(x.merged_into_id)||x.merged_into_id===x.id||!families.has(x.merged_into_id)))return recoveryConflict();}
 for(const t of trials.values()){
  const start=recoveryInstant(t.starts_at),created=recoveryInstant(t.created_at);stamp(t.deleted_at,now);
  if(!families.has(t.family_id)||!demo(t.child_id)||!TRIAL_STATUS_KEYS.includes(t.status)||created>now||created>start||(t.status==='attended'||t.status==='no_show')&&start>now||t.rebook_pending!==0&&t.rebook_pending!==1)return recoveryConflict();
  if(t.rescheduled_from_id!==null){const old=trials.get(t.rescheduled_from_id);if(!old||old.family_id!==t.family_id||old.child_id!==t.child_id||next.has(old.id)||created<recoveryInstant(old.created_at)||old.status==='no_show'&&created<recoveryInstant(old.starts_at))return recoveryConflict();next.set(old.id,t);}
 }
 // Complete bounded graph validation: every node visited once, including disconnected cycles.
 const done=new Set<string>();for(const t of trials.values()){const path=new Set<string>();let x:RecoveryRow|undefined=t;while(x&&!done.has(x.id)){if(path.has(x.id))return recoveryConflict();path.add(x.id);x=next.get(x.id);}for(const id of path)done.add(id);}
 for(const t of trials.values()){const successor=next.get(t.id);if(successor&&t.status!=='no_show'&&t.status!=='rescheduled'||!successor&&t.status==='rescheduled'||t.rebook_pending===1&&successor)return recoveryConflict();}
 const first=new Map<string,RecoveryRow>();
 for(const t of trials.values()){
  const fam=families.get(t.family_id)!;if(fam.deleted_at!==null||fam.anonymized_at!==null||fam.merged_into_id!==null||fam.contact_opt_out!==0||t.deleted_at!==null||t.status!=='no_show'||t.starts_at<f.from||t.starts_at>f.asOf)continue;
  const old=first.get(t.family_id);if(!old||t.starts_at<old.starts_at||t.starts_at===old.starts_at&&t.id<old.id)first.set(t.family_id,t);
 }
 const result=new Map<string,RecoveryBucket>();
 for(const [family,root] of first){
  if(root.rebook_pending===1){result.set(family,'no_rebook');continue;}
  let x=next.get(root.id);if(!x)return recoveryConflict();
  const deadline=recoveryInstant(root.starts_at)+window;let bucket:RecoveryBucket='rebooked_not_recovered';
  // Follow the persisted successor relation, not timestamp adjacency or independent sibling trials.
  while(x){
   if(x.deleted_at!==null)break;
   const start=recoveryInstant(x.starts_at),created=recoveryInstant(x.created_at);
   if(created>deadline)break;
   if(x.status==='attended'){if(start>=recoveryInstant(root.starts_at)&&start<=deadline&&start<=now)bucket='recovered';break;}
   if(x.status==='booked'){if(start>now&&start<=deadline)bucket='rebooked_upcoming';break;}
   x=next.get(x.id);
  }
  result.set(family,bucket);
 }
 return result;
}
export function protectRecovery(f:RecoveryProjection,windowDays:number){
 const classified=classifyRecovery(f,windowDays),counts=RECOVERY_BUCKETS.map(bucket=>({bucket,count:[...classified.values()].filter(v=>v===bucket).length}));
 const total=classified.size,safe=total>=RECOVERY_FLOOR&&counts.every(c=>c.count>=RECOVERY_FLOOR),recovered=counts[0]!.count;
 return {from:f.from,as_of:f.asOf,window_days:windowDays,min_group_size:RECOVERY_FLOOR,suppressed:!safe,cells:counts.map(c=>({bucket:c.bucket,count:safe?c.count:null})),total:safe?total:null,recovery_rate_percent:safe?Math.round(10000*recovered/total)/100:null};
}

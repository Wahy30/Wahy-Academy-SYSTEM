import { ApiError } from '../../contracts/api';
import type { StageKey } from '../../contracts/types';
import { FINAL_CONVERSION_STAGES,FUNNEL_ORDER } from '../pipeline/keys';
import { WEEKLY_MIN } from './weekly-summary-policy';
export const BACKLOG_SETTINGS={enabled:'assistant.followup_backlog_enabled',shortDays:'assistant.followup_backlog_short_days',longDays:'assistant.followup_backlog_long_days'} as const;
export type BacklogRaw=Record<keyof typeof BACKLOG_SETTINGS,string|null>;
export const BACKLOG_FLOOR=WEEKLY_MIN,DAY_MS=86400000;
export const BACKLOG_STAGES=Object.freeze(FUNNEL_ORDER.filter(s=>!(FINAL_CONVERSION_STAGES as readonly StageKey[]).includes(s)));
export const BACKLOG_BUCKETS=['up_to_short','over_short_to_long','over_long'] as const;
export type Bucket=(typeof BACKLOG_BUCKETS)[number];
export const backlogConflict=():never=>{throw new ApiError('conflict','followup backlog unavailable');};
export const backlogInvalid=():never=>{throw new ApiError('validation','invalid followup backlog input');};
function integer(v:unknown){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>90)return backlogConflict();return v;}
export function backlogConfig(raw:BacklogRaw){
 try{const enabled:unknown=raw.enabled===null?false:JSON.parse(raw.enabled),shortDays=integer(raw.shortDays===null?3:JSON.parse(raw.shortDays)),longDays=integer(raw.longDays===null?7:JSON.parse(raw.longDays));if(typeof enabled!=='boolean'||shortDays>=longDays)return backlogConflict();return {enabled,shortDays,longDays};}catch{return backlogConflict();}
}
export function backlogInstant(v:unknown){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return backlogInvalid();const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v)return backlogInvalid();return n;}
export type BacklogRow={id:string;stage_key:StageKey;next_step_at:string};
type Cell={stage_key:StageKey;bucket:Bucket;count:number|null};
export function protectBacklog(rows:readonly BacklogRow[],asOf:string,shortDays:number,longDays:number){
 const now=backlogInstant(asOf);integer(shortDays);integer(longDays);if(shortDays>=longDays||rows.length>1000)return backlogConflict();
 const seen=new Map<string,BacklogRow>(),cells:Cell[]=BACKLOG_STAGES.flatMap(stage_key=>BACKLOG_BUCKETS.map(bucket=>({stage_key,bucket,count:0})));
 for(const r of rows){
  if(!/^demo_[a-z0-9_]{1,80}$/.test(r.id)||!BACKLOG_STAGES.includes(r.stage_key))return backlogConflict();
  const age=now-backlogInstant(r.next_step_at);if(age<=0)return backlogConflict(); // projection must already satisfy shared overdue predicate
  const old=seen.get(r.id);if(old){if(old.stage_key!==r.stage_key||old.next_step_at!==r.next_step_at)return backlogConflict();continue;}seen.set(r.id,r);
  const bucket:Bucket=age<=shortDays*DAY_MS?'up_to_short':age<=longDays*DAY_MS?'over_short_to_long':'over_long';
  const cell=cells.find(c=>c.stage_key===r.stage_key&&c.bucket===bucket)!;cell.count=cell.count!+1;
 }
 // Complementary suppression: the complete fixed cross-tab, its marginals AND total are one release.
 const safe=cells.every(c=>c.count!>=BACKLOG_FLOOR);
 return {as_of:asOf,short_days:shortDays,long_days:longDays,min_group_size:BACKLOG_FLOOR,suppressed:!safe,cells:cells.map(c=>({...c,count:safe?c.count:null})),stage_totals:BACKLOG_STAGES.map(stage_key=>({stage_key,count:safe?cells.filter(c=>c.stage_key===stage_key).reduce((n,c)=>n+c.count!,0):null})),bucket_totals:BACKLOG_BUCKETS.map(bucket=>({bucket,count:safe?cells.filter(c=>c.bucket===bucket).reduce((n,c)=>n+c.count!,0):null})),total:safe?seen.size:null};
}

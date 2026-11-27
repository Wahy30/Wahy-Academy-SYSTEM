import { cairoToday } from '../../shared/time';
import { PRIORITY_SETTINGS,PRIORITY_DAILY_MAX,priorityConfig,type PriorityRaw } from './priority-settings';
import { PRIORITY_ACTOR_SQL,priorityForbidden,priorityConflict,type PriorityActor,type PriorityCtx } from './priority-validation';
import { priorityFixture,type PriorityFixture } from './priority-fixtures';
import { priorityPolicy } from './priority-policy';
import { evaluatePriority,PRIORITY_ENGINE,type PriorityResult,type PriorityValue } from './priority-engine';
export type PriorityAction='proposed'|'regenerated'|'approved'|'rejected'|'reviewed';
export type PriorityStatus='pending'|'blocked'|'approved'|'rejected'|'reviewed';
export type Fixture=ReturnType<typeof priorityFixture>;
export interface PriorityRow{
 id:string;priority_fixture_key:PriorityFixture;priority_revision:number;priority_version:number;priority_engine_key:typeof PRIORITY_ENGINE;priority_policy_json:string;
 priority_outcome:PriorityResult['outcome'];priority_reason_key:PriorityResult['reason'];priority_score:number|null;priority_value:PriorityValue|null;
 priority_action:PriorityAction;priority_status:PriorityStatus;priority_creator_id:string;priority_valid_until:string;priority_retain_until:string;created_at:string;
}
const H='assistant_priority_history',settingSql='SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL';
const keys=Object.keys(PRIORITY_SETTINGS) as (keyof typeof PRIORITY_SETTINGS)[];
const usageSql="SELECT COUNT(*) FROM (SELECT 1 FROM "+H+" WHERE priority_day=?1 AND priority_action IN ('proposed','regenerated') LIMIT "+(PRIORITY_DAILY_MAX+1)+")";
const cols='id,priority_fixture_key,priority_revision,priority_version,priority_engine_key,priority_policy_json,priority_outcome,priority_reason_key,priority_score,priority_value,priority_action,priority_status,priority_creator_id,priority_valid_until,priority_retain_until,created_at';
export function verifiedResult(f:Fixture,r:PriorityRow):PriorityResult{
 if(r.priority_engine_key!==PRIORITY_ENGINE||r.priority_fixture_key!==f.key)return priorityConflict();
 let p:ReturnType<typeof priorityPolicy>;
 try{p=priorityPolicy(JSON.parse(r.priority_policy_json));}catch{return priorityConflict();}
 if(JSON.stringify(p)!==r.priority_policy_json)return priorityConflict();
 const result=evaluatePriority({signals:f.signals},p);
 if(result.outcome!==r.priority_outcome||result.reason!==r.priority_reason_key||result.score!==r.priority_score||result.priority!==r.priority_value)return priorityConflict();
 return result;
}
export async function prioritySnapshot(ctx:PriorityCtx,actor:PriorityActor,f:Fixture){
 const day=cairoToday(ctx.now),[live,settings,latest,usage]=await ctx.db.batch([
  ctx.db.prepare(PRIORITY_ACTOR_SQL).bind(actor.userId,actor.role),
  ctx.db.prepare('SELECT '+keys.map((k,i)=>'(SELECT value_json FROM settings WHERE key=?'+(i+1)+' AND deleted_at IS NULL) AS "'+k+'"').join(',')).bind(...keys.map(k=>PRIORITY_SETTINGS[k])),
  ctx.db.prepare('SELECT '+cols+' FROM '+H+' WHERE priority_fixture_key=?1 ORDER BY priority_revision DESC LIMIT 1').bind(f.key),
  ctx.db.prepare('SELECT ('+usageSql+') AS used').bind(day)
 ]);
 if(!live?.results?.length)return priorityForbidden();
 const raw=settings?.results?.[0] as unknown as PriorityRaw|undefined;
 if(!raw||!latest||!usage)return priorityConflict();
 const config=priorityConfig(raw);if(!config.enabled)return priorityForbidden();
 const used=(usage.results?.[0] as {used?:number}|undefined)?.used;
 if(typeof used!=='number'||!Number.isSafeInteger(used)||used<0)return priorityConflict();
 const r=(latest.results?.[0]??null) as unknown as PriorityRow|null;
 if(r)verifiedResult(f,r);
 return {day,raw,config,used,latest:r};
}
export type PrioritySnapshot=Awaited<ReturnType<typeof prioritySnapshot>>;
export function guardPriorityWrite(ctx:PriorityCtx,actor:PriorityActor,f:Fixture,s:PrioritySnapshot,consume:boolean){
 ctx.tx.assert(PRIORITY_ACTOR_SQL,[actor.userId,actor.role]);
 for(const k of keys)ctx.tx.assert('SELECT 1 WHERE ('+settingSql+') IS ?2',[PRIORITY_SETTINGS[k],s.raw[k]]);
 if(s.latest)ctx.tx.assert('SELECT 1 FROM '+H+' WHERE id=?1 AND priority_fixture_key=?2 AND priority_revision=?3 AND NOT EXISTS(SELECT 1 FROM '+H+' WHERE priority_fixture_key=?2 AND priority_revision>?3)',[s.latest.id,f.key,s.latest.priority_revision]);
 else ctx.tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM '+H+' WHERE priority_fixture_key=?1)',[f.key]);
 if(consume)ctx.tx.assert('SELECT 1 WHERE ('+usageSql+')<?2',[s.day,s.config.limit]);
}

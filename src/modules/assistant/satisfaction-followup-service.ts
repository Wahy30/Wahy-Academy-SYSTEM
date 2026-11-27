import { ApiError,type Authorization } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import type { Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { canonicalFamilyId,FAMILY_AND_MERGED_SQL } from '../families/queries';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import { exact,invalid,conflict,forbidden,satisfactionConfig,assessSatisfaction,SATISFACTION_SETTINGS,type SatisfactionRaw } from './satisfaction-followup-policy';
import { satisfactionFixture,isSatisfactionFixtureFamily } from './satisfaction-followup-fixtures';
export interface SatisfactionCtx{db:D1Database;auth:Authorization;tx:Tx;now:Date}
type LocalEnv=Pick<Env,'APP_ENV'|'DB'>;
const W='family_satisfaction_followups',S='satisfaction_followup_status',K='satisfaction_followup_subscription_key',LIVE='SELECT 1 FROM families WHERE id=?1 AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL',ACTOR='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
const keys=Object.keys(SATISFACTION_SETTINGS) as (keyof typeof SATISFACTION_SETTINGS)[];
type Status='pending'|'reviewed'|'skipped'|'cancelled'|'erased';
type Row={id:string;family_id:string;satisfaction_followup_subscription_key:string|null;satisfaction_followup_status:Status;satisfaction_followup_start_date:string|null;satisfaction_followup_days:number|null;satisfaction_followup_due_date:string|null;satisfaction_followup_cairo_day:string|null;satisfaction_followup_reviewed_at:string|null;created_at:string;updated_at:string};
function actor(env:LocalEnv,ctx:SatisfactionCtx,write:boolean){
 const p=ctx.auth.principal;if(env.APP_ENV!=='local'||env.DB!==ctx.db||p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||ctx.auth.permission!=='reports.read'||ctx.auth.scope!=='all'||scopeFor(p.role,'reports.read')!=='all'||ctx.tx.actor!=='user:'+p.userId)return forbidden();
 if(!Number.isFinite(ctx.now.getTime())||write&&ctx.tx.pending!==0)return conflict();return p;
}
type Actor=ReturnType<typeof actor>;
const lineage='family_id IN '+FAMILY_AND_MERGED_SQL;
const cols='id,family_id,satisfaction_followup_subscription_key,satisfaction_followup_status,satisfaction_followup_start_date,satisfaction_followup_days,satisfaction_followup_due_date,satisfaction_followup_cairo_day,satisfaction_followup_reviewed_at,created_at,updated_at';
async function snapshot(ctx:SatisfactionCtx,p:Actor,key:unknown){
 const f=satisfactionFixture(key,cairoToday(ctx.now)),id=await canonicalFamilyId(ctx.db,f.family);if(!isSatisfactionFixtureFamily(id))return forbidden();
 const [live,settings,fam,membersResult,history]=await ctx.db.batch([
  ctx.db.prepare(ACTOR).bind(p.userId,p.role),
  ctx.db.prepare('SELECT '+keys.map((k,i)=>'(SELECT value_json FROM settings WHERE key=?'+(i+1)+' AND deleted_at IS NULL) AS "'+k+'"').join(',')).bind(...keys.map(k=>SATISFACTION_SETTINGS[k])),
  ctx.db.prepare(LIVE.replace('SELECT 1','SELECT contact_opt_out')).bind(id),
  ctx.db.prepare('SELECT id FROM families WHERE id IN '+FAMILY_AND_MERGED_SQL+' ORDER BY id LIMIT 101').bind(id),
  ctx.db.prepare('SELECT '+cols+' FROM '+W+' WHERE '+lineage+' OR '+K+'=?2 ORDER BY id LIMIT 101').bind(id,f.key)
 ]);
 if(!live?.results?.length)return forbidden();
 const raw=settings?.results?.[0] as unknown as SatisfactionRaw|undefined,root=fam?.results?.[0] as {contact_opt_out:number}|undefined;
 if(!raw||!root||!membersResult||!history)return conflict();const config=satisfactionConfig(raw);if(!config.enabled)return forbidden();
 const members=membersResult.results.map(x=>(x as {id:string}).id),all=history.results as unknown as Row[],at=ctx.now.toISOString();
 if(members.length>100||all.length>100||!members.includes(f.family)||members.some(x=>!isSatisfactionFixtureFamily(x))||all.some(r=>r.family_id!==id||r.satisfaction_followup_status==='erased'||r.updated_at>at))return conflict();
 const row=all.find(r=>r.satisfaction_followup_subscription_key===f.key),assessment=assessSatisfaction(f.rootStart,f.current,ctx.now,config.days);
 if(row&&row.satisfaction_followup_start_date!==f.rootStart)return conflict();
 return {id,key:f.key,rootStart:f.rootStart,raw,config,members,all,row,optedOut:root.contact_opt_out!==0,assessment};
}
type Snapshot=Awaited<ReturnType<typeof snapshot>>;
function guard(ctx:SatisfactionCtx,p:Actor,s:Snapshot){
 ctx.tx.assert(ACTOR,[p.userId,p.role]);ctx.tx.assert(LIVE+' AND contact_opt_out=?2',[s.id,s.optedOut?1:0]);
 for(const k of keys)ctx.tx.assert('SELECT 1 WHERE (SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL) IS ?2',[SATISFACTION_SETTINGS[k],s.raw[k]]);
 ctx.tx.assert('SELECT 1 WHERE (SELECT COUNT(*) FROM families WHERE id IN '+FAMILY_AND_MERGED_SQL+')=?2 AND NOT EXISTS(SELECT 1 FROM families WHERE id IN '+FAMILY_AND_MERGED_SQL+' AND id NOT IN (SELECT value FROM json_each(?3)))',[s.id,s.members.length,JSON.stringify(s.members)]);
 const where='('+lineage+' OR '+K+'=?4)';
 ctx.tx.assert('SELECT 1 WHERE (SELECT COUNT(*) FROM '+W+' WHERE '+where+')=?2 AND NOT EXISTS(SELECT 1 FROM '+W+' w WHERE '+where+" AND NOT EXISTS(SELECT 1 FROM json_each(?3) j WHERE json_extract(j.value,'$.id')=w.id AND json_extract(j.value,'$.family_id')=w.family_id AND json_extract(j.value,'$.satisfaction_followup_status')=w.satisfaction_followup_status AND json_extract(j.value,'$.updated_at')=w.updated_at))",[s.id,s.all.length,JSON.stringify(s.all.map(r=>({id:r.id,family_id:r.family_id,satisfaction_followup_status:r.satisfaction_followup_status,updated_at:r.updated_at}))),s.key]);
}
const view=(r:Row)=>({id:r.id,status:r.satisfaction_followup_status,start_date:r.satisfaction_followup_start_date,days:r.satisfaction_followup_days,due_date:r.satisfaction_followup_due_date,cairo_day:r.satisfaction_followup_cairo_day,reviewed_at:r.satisfaction_followup_reviewed_at});
export async function evaluateSatisfactionFollowup(env:LocalEnv,ctx:SatisfactionCtx,input:unknown){
 const p=actor(env,ctx,true),s=await snapshot(ctx,p,exact(input,['fixture_key']).fixture_key),at=ctx.now.toISOString(),r=s.row;
 if(s.optedOut||!s.assessment.active){
  if(r?.satisfaction_followup_status==='pending'){guard(ctx,p,s);ctx.tx.run('UPDATE '+W+" SET "+S+"='cancelled',updated_at=?2 WHERE id=?1 AND "+S+"='pending'",[r.id,at],{entity:W,entityId:r.id,action:'cancel',after:{status:'cancelled',reason:s.optedOut?'contact_opt_out':'inactive'}});await ctx.tx.commit();}
  return {outcome:'blocked' as const,followup:null};
 }
 if(r)return {outcome:r.satisfaction_followup_status==='pending'?'pending' as const:'closed' as const,followup:view(r)};
 if(!s.assessment.eligible)return {outcome:'not_due' as const,followup:null};
 if(s.all.length>=100)return conflict();
 const id=ulid(),{due,today}=s.assessment;guard(ctx,p,s);
 ctx.tx.run('INSERT INTO '+W+"(id,family_id,satisfaction_followup_subscription_key,satisfaction_followup_status,satisfaction_followup_start_date,satisfaction_followup_days,satisfaction_followup_due_date,satisfaction_followup_cairo_day,created_at,created_by,updated_at) VALUES(?1,?2,?3,'pending',?4,?5,?6,?7,?8,?9,?8)",[id,s.id,s.key,s.rootStart,s.config.days,due,today,at,ctx.tx.actor],{entity:W,entityId:id,action:'create',after:{status:'pending'}});
 await ctx.tx.commit();return {outcome:'pending' as const,followup:{id,status:'pending',start_date:s.rootStart,days:s.config.days,due_date:due,cairo_day:today,reviewed_at:null}};
}
export async function getSatisfactionFollowup(env:LocalEnv,ctx:SatisfactionCtx,input:unknown){
 const p=actor(env,ctx,false),s=await snapshot(ctx,p,exact(input,['fixture_key']).fixture_key);if(s.optedOut||!s.assessment.active)return forbidden();
 if(!s.row)throw new ApiError('not_found','satisfaction followup not found');return view(s.row);
}
export async function reviewSatisfactionFollowup(env:LocalEnv,ctx:SatisfactionCtx,input:unknown){
 const p=actor(env,ctx,true),v=exact(input,['fixture_key','followup_id','expected_status','decision']);
 if(typeof v.followup_id!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(v.followup_id)||v.expected_status!=='pending'||(v.decision!=='reviewed'&&v.decision!=='skipped'))return invalid();
 const s=await snapshot(ctx,p,v.fixture_key),r=s.row,at=ctx.now.toISOString();if(s.optedOut||!s.assessment.active)return forbidden();
 if(!r||r.id!==v.followup_id||r.satisfaction_followup_status!=='pending')return conflict();
 guard(ctx,p,s);ctx.tx.run('UPDATE '+W+' SET '+S+'=?2,satisfaction_followup_reviewed_by=?3,satisfaction_followup_reviewed_at=?4,updated_at=?4 WHERE id=?1 AND '+S+"='pending'",[r.id,v.decision,p.userId,at],{entity:W,entityId:r.id,action:v.decision,after:{status:v.decision}});
 await ctx.tx.commit();return view({...r,satisfaction_followup_status:v.decision,satisfaction_followup_reviewed_at:at,updated_at:at});
}

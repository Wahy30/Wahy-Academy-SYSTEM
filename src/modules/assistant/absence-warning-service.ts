import { ApiError,type Authorization } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import type { Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { canonicalFamilyId,FAMILY_AND_MERGED_SQL } from '../families/queries';
import { ulid } from '../../shared/ulid';
import { exact,invalid,conflict,forbidden,absenceConfig,assessAbsence,ABSENCE_SETTINGS,type AbsenceRaw } from './absence-warning-policy';
import { absenceFixture,isAbsenceFixtureFamily } from './absence-warning-fixtures';
export interface AbsenceCtx{db:D1Database;auth:Authorization;tx:Tx;now:Date}
type LocalEnv=Pick<Env,'APP_ENV'|'DB'>;
const W='family_absence_warnings',S='absence_warning_status',LIVE='SELECT 1 FROM families WHERE id=?1 AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL',ACTOR='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
const keys=Object.keys(ABSENCE_SETTINGS) as (keyof typeof ABSENCE_SETTINGS)[];
type Status='pending'|'reviewed'|'dismissed'|'cancelled'|'erased';
type Row={id:string;family_id:string;absence_warning_subscription_key:string|null;absence_warning_status:Status;absence_warning_threshold:number|null;absence_warning_as_of:string|null;absence_warning_streak_end:string|null;absence_warning_conflict_at:string|null;absence_warning_reviewed_at:string|null;created_at:string;updated_at:string};
function actor(env:LocalEnv,ctx:AbsenceCtx,write:boolean){
 const p=ctx.auth.principal;
 if(env.APP_ENV!=='local'||env.DB!==ctx.db||p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||ctx.auth.permission!=='reports.read'||ctx.auth.scope!=='all'||scopeFor(p.role,'reports.read')!=='all'||ctx.tx.actor!=='user:'+p.userId)return forbidden();
 if(!Number.isFinite(ctx.now.getTime())||write&&ctx.tx.pending!==0)return conflict();return p;
}
type Actor=ReturnType<typeof actor>;
const lineage='family_id IN '+FAMILY_AND_MERGED_SQL;
const cols='id,family_id,absence_warning_subscription_key,absence_warning_status,absence_warning_threshold,absence_warning_as_of,absence_warning_streak_end,absence_warning_conflict_at,absence_warning_reviewed_at,created_at,updated_at';
async function snapshot(ctx:AbsenceCtx,p:Actor,key:unknown){
 const f=absenceFixture(key),id=await canonicalFamilyId(ctx.db,f.family);if(!isAbsenceFixtureFamily(id))return forbidden();
 const [live,settings,fam,membersResult,history]=await ctx.db.batch([
  ctx.db.prepare(ACTOR).bind(p.userId,p.role),
  ctx.db.prepare('SELECT '+keys.map((k,i)=>'(SELECT value_json FROM settings WHERE key=?'+(i+1)+' AND deleted_at IS NULL) AS "'+k+'"').join(',')).bind(...keys.map(k=>ABSENCE_SETTINGS[k])),
  ctx.db.prepare(LIVE.replace('SELECT 1','SELECT contact_opt_out')).bind(id),
  ctx.db.prepare('SELECT id FROM families WHERE id IN '+FAMILY_AND_MERGED_SQL+' ORDER BY id LIMIT 101').bind(id),
  ctx.db.prepare('SELECT '+cols+' FROM '+W+' WHERE '+lineage+' OR absence_warning_subscription_key=?2 ORDER BY created_at,id LIMIT 101').bind(id,f.key)
 ]);
 if(!live?.results?.length)return forbidden();
 const raw=settings?.results?.[0] as unknown as AbsenceRaw|undefined,root=fam?.results?.[0] as {contact_opt_out:number}|undefined;
 if(!raw||!root||!membersResult||!history)return conflict();const config=absenceConfig(raw);if(!config.enabled)return forbidden();
 const members=membersResult.results.map(x=>(x as {id:string}).id),all=history.results as unknown as Row[],at=ctx.now.toISOString();
 if(members.length>100||all.length>100||!members.includes(f.family)||members.some(x=>!isAbsenceFixtureFamily(x))||all.some(r=>r.family_id!==id||r.absence_warning_status==='erased'||r.updated_at>at))return conflict();
 const rows=all.filter(r=>r.absence_warning_subscription_key===f.key);
 return {id,key:f.key,raw,config,members,rows,all,optedOut:root.contact_opt_out!==0,active:f.active,facts:f.facts.filter(x=>x.recordedAt<=at)};
}
type Snapshot=Awaited<ReturnType<typeof snapshot>>;
function guard(ctx:AbsenceCtx,p:Actor,s:Snapshot){
 ctx.tx.assert(ACTOR,[p.userId,p.role]);ctx.tx.assert(LIVE+' AND contact_opt_out=?2',[s.id,s.optedOut?1:0]);
 for(const k of keys)ctx.tx.assert('SELECT 1 WHERE (SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL) IS ?2',[ABSENCE_SETTINGS[k],s.raw[k]]);
 ctx.tx.assert('SELECT 1 WHERE (SELECT COUNT(*) FROM families WHERE id IN '+FAMILY_AND_MERGED_SQL+')=?2 AND NOT EXISTS(SELECT 1 FROM families WHERE id IN '+FAMILY_AND_MERGED_SQL+' AND id NOT IN (SELECT value FROM json_each(?3)))',[s.id,s.members.length,JSON.stringify(s.members)]);
 const where='('+lineage+' OR absence_warning_subscription_key=?4)';
 ctx.tx.assert('SELECT 1 WHERE (SELECT COUNT(*) FROM '+W+' WHERE '+where+')=?2 AND NOT EXISTS(SELECT 1 FROM '+W+' w WHERE '+where+" AND NOT EXISTS(SELECT 1 FROM json_each(?3) j WHERE json_extract(j.value,'$.id')=w.id AND json_extract(j.value,'$.family_id')=w.family_id AND json_extract(j.value,'$.absence_warning_status')=w.absence_warning_status AND json_extract(j.value,'$.updated_at')=w.updated_at AND json_extract(j.value,'$.absence_warning_conflict_at') IS w.absence_warning_conflict_at))",[s.id,s.all.length,JSON.stringify(s.all.map(r=>({id:r.id,family_id:r.family_id,absence_warning_status:r.absence_warning_status,updated_at:r.updated_at,absence_warning_conflict_at:r.absence_warning_conflict_at}))),s.key]);
}
const view=(r:Row)=>({id:r.id,status:r.absence_warning_status,threshold:r.absence_warning_threshold,as_of:r.absence_warning_as_of,conflict:r.absence_warning_conflict_at!==null,reviewed_at:r.absence_warning_reviewed_at});
export async function evaluateAbsenceWarning(env:LocalEnv,ctx:AbsenceCtx,input:unknown){
 const p=actor(env,ctx,true),s=await snapshot(ctx,p,exact(input,['fixture_key']).fixture_key),at=ctx.now.toISOString(),pending=s.rows.find(r=>r.absence_warning_status==='pending');
 if(s.optedOut||!s.active){
  if(pending){guard(ctx,p,s);ctx.tx.run('UPDATE '+W+" SET "+S+"='cancelled',updated_at=?2 WHERE id=?1 AND "+S+"='pending'",[pending.id,at],{entity:W,entityId:pending.id,action:'cancel',after:{status:'cancelled',reason:s.optedOut?'contact_opt_out':'inactive'}});await ctx.tx.commit();}
  return {outcome:'blocked' as const,warning:null};
 }
 const assessment=assessAbsence(s.facts,at,s.config.threshold);
 if(assessment.kind==='conflict'){
  if(pending&&pending.absence_warning_conflict_at===null){
   guard(ctx,p,s);ctx.tx.run('UPDATE '+W+' SET absence_warning_conflict_at=?2,updated_at=?2 WHERE id=?1 AND absence_warning_conflict_at IS NULL AND '+S+"='pending'",[pending.id,at],{entity:W,entityId:pending.id,action:'attendance_conflict',after:{reason:'conflicting_attendance'}});await ctx.tx.commit();
   return {outcome:'conflict' as const,warning:view({...pending,absence_warning_conflict_at:at,updated_at:at})};
  }
  return {outcome:'conflict' as const,warning:pending?view(pending):null};
 }
 if(pending)return {outcome:pending.absence_warning_conflict_at!==null?'conflict' as const:'pending' as const,warning:view(pending)};
 if(s.rows.some(r=>r.absence_warning_status==='cancelled'))return {outcome:'review_required' as const,warning:null};
 if(assessment.kind!=='due')return {outcome:'not_due' as const,warning:null};
 const previous=s.rows[s.rows.length-1];
 // A genuinely new streak requires an intervening held lesson AND every contributing absence after the last review.
 if(previous&&(!previous.absence_warning_reviewed_at||!previous.absence_warning_streak_end||assessment.first<=previous.absence_warning_reviewed_at||!assessment.lastHeld||assessment.lastHeld<=previous.absence_warning_streak_end))return {outcome:'not_due' as const,warning:null};
 if(s.all.length>=100)return conflict();
 const id=ulid();guard(ctx,p,s);
 ctx.tx.run('INSERT INTO '+W+"(id,family_id,absence_warning_subscription_key,absence_warning_status,absence_warning_threshold,absence_warning_as_of,absence_warning_streak_end,created_at,created_by,updated_at) VALUES(?1,?2,?3,'pending',?4,?5,?6,?5,?7,?5)",[id,s.id,s.key,s.config.threshold,at,assessment.last,ctx.tx.actor],{entity:W,entityId:id,action:'create',after:{status:'pending'}});
 await ctx.tx.commit();return {outcome:'pending' as const,warning:{id,status:'pending',threshold:s.config.threshold,as_of:at,conflict:false,reviewed_at:null}};
}
export async function getAbsenceWarning(env:LocalEnv,ctx:AbsenceCtx,input:unknown){
 const p=actor(env,ctx,false),s=await snapshot(ctx,p,exact(input,['fixture_key']).fixture_key);if(s.optedOut||!s.active)return forbidden();
 const r=s.rows.find(x=>x.absence_warning_status==='pending')??s.rows[s.rows.length-1];if(!r)throw new ApiError('not_found','absence warning not found');
 if(r.absence_warning_status==='pending'&&r.absence_warning_conflict_at===null&&assessAbsence(s.facts,ctx.now.toISOString(),s.config.threshold).kind==='conflict')return conflict();return view(r);
}
export async function reviewAbsenceWarning(env:LocalEnv,ctx:AbsenceCtx,input:unknown){
 const p=actor(env,ctx,true),v=exact(input,['fixture_key','warning_id','expected_status','expected_conflict','decision']);
 if(typeof v.warning_id!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(v.warning_id)||(v.expected_status!=='pending'&&v.expected_status!=='cancelled')||typeof v.expected_conflict!=='boolean'||(v.decision!=='reviewed'&&v.decision!=='dismissed'))return invalid();
 const s=await snapshot(ctx,p,v.fixture_key),r=s.rows.find(x=>x.id===v.warning_id),at=ctx.now.toISOString();if(s.optedOut||!s.active)return forbidden();
 if(!r||r.absence_warning_status!==v.expected_status||(r.absence_warning_conflict_at!==null)!==v.expected_conflict)return conflict();
 if(r.absence_warning_status==='pending'&&r.absence_warning_conflict_at===null&&assessAbsence(s.facts,at,s.config.threshold).kind==='conflict')return conflict();
 guard(ctx,p,s);ctx.tx.run('UPDATE '+W+' SET '+S+'=?2,absence_warning_reviewed_by=?3,absence_warning_reviewed_at=?4,updated_at=?4 WHERE id=?1 AND '+S+'=?5',[r.id,v.decision,p.userId,at,v.expected_status],{entity:W,entityId:r.id,action:v.decision,after:{status:v.decision,conflict_acknowledged:v.expected_conflict}});
 await ctx.tx.commit();return view({...r,absence_warning_status:v.decision,absence_warning_reviewed_at:at,updated_at:at});
}

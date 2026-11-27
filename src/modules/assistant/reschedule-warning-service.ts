import { ApiError,type Authorization } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import type { Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { canonicalFamilyId,FAMILY_AND_MERGED_SQL } from '../families/queries';
import { ulid } from '../../shared/ulid';
import { exact,invalid,conflict,forbidden,warningConfig,evaluateWarning,WARNING_SETTINGS,instant,type WarningRaw } from './reschedule-warning-policy';
import { warningFixture,warningFixtureById } from './reschedule-warning-fixtures';
export interface WarningCtx{db:D1Database;auth:Authorization;tx:Tx;now:Date}
type LocalEnv=Pick<Env,'APP_ENV'|'DB'>;
export const WARNING_TABLE='family_reschedule_warnings';
const W=WARNING_TABLE,STATUS='reschedule_warning_status',LIVE='SELECT 1 FROM families WHERE id=?1 AND merged_into_id IS NULL AND deleted_at IS NULL AND anonymized_at IS NULL';
const ACTOR='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
const keys=Object.keys(WARNING_SETTINGS) as (keyof typeof WARNING_SETTINGS)[];
type Status='pending'|'reviewed'|'dismissed'|'cancelled'|'superseded'|'erased';
export type WarningRow={id:string;family_id:string;reschedule_warning_status:Status;reschedule_warning_threshold:number|null;reschedule_warning_window_days:number|null;reschedule_warning_as_of:string|null;reschedule_warning_reviewed_at:string|null;updated_at:string;created_at:string};
function actor(env:LocalEnv,ctx:WarningCtx,write:boolean){
 const p=ctx.auth.principal;if(env.APP_ENV!=='local'||env.DB!==ctx.db||p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||ctx.auth.permission!=='reports.read'||ctx.auth.scope!=='all'||scopeFor(p.role,'reports.read')!=='all'||ctx.tx.actor!=='user:'+p.userId)return forbidden();
 if(!Number.isFinite(ctx.now.getTime())||write&&ctx.tx.pending!==0)return conflict();return p;
}
type Actor=ReturnType<typeof actor>;
const colList='id,family_id,reschedule_warning_status,reschedule_warning_threshold,reschedule_warning_window_days,reschedule_warning_as_of,reschedule_warning_reviewed_at,created_at,updated_at';
const historySql='SELECT '+colList+' FROM '+W+' WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' ORDER BY created_at,id LIMIT 101';
const lineageSql='SELECT id FROM families WHERE id IN '+FAMILY_AND_MERGED_SQL+' ORDER BY id LIMIT 101';
async function snapshot(ctx:WarningCtx,p:Actor,key:unknown){
 const f=warningFixture(key),id=await canonicalFamilyId(ctx.db,f.id);if(!warningFixtureById(id))return forbidden();
 const [live,settings,fam,lineage,history]=await ctx.db.batch([
  ctx.db.prepare(ACTOR).bind(p.userId,p.role),
  ctx.db.prepare('SELECT '+keys.map((k,i)=>'(SELECT value_json FROM settings WHERE key=?'+(i+1)+' AND deleted_at IS NULL) AS "'+k+'"').join(',')).bind(...keys.map(k=>WARNING_SETTINGS[k])),
  ctx.db.prepare(LIVE.replace('SELECT 1','SELECT contact_opt_out')).bind(id),
  ctx.db.prepare(lineageSql).bind(id),ctx.db.prepare(historySql).bind(id)
 ]);
 if(!live?.results?.length)return forbidden();
 const raw=settings?.results?.[0] as unknown as WarningRaw|undefined,root=fam?.results?.[0] as {contact_opt_out:number}|undefined;
 if(!raw||!root||!lineage||!history)return conflict();
 const config=warningConfig(raw);if(!config.enabled)return forbidden();
 const members=lineage.results.map(x=>(x as {id:string}).id),rows=history.results as unknown as WarningRow[];
 if(members.length>100||rows.length>100||!members.includes(f.id)||members.some(x=>!warningFixtureById(x))||rows.some(r=>r.family_id!==id||r.reschedule_warning_status==='erased'||r.created_at>ctx.now.toISOString()||r.reschedule_warning_reviewed_at!==null&&r.reschedule_warning_reviewed_at>ctx.now.toISOString()))return conflict();
 const fixtures=members.map(x=>warningFixtureById(x)!);return {id,raw,config,members,rows,optedOut:root.contact_opt_out!==0,active:fixtures.some(x=>x.active),facts:fixtures.flatMap(x=>x.facts).filter(x=>x.at<=ctx.now.toISOString())};
}
type Snapshot=Awaited<ReturnType<typeof snapshot>>;
function guard(ctx:WarningCtx,p:Actor,s:Snapshot){
 ctx.tx.assert(ACTOR,[p.userId,p.role]);ctx.tx.assert(LIVE+' AND contact_opt_out=?2',[s.id,s.optedOut?1:0]);
 for(const k of keys)ctx.tx.assert('SELECT 1 WHERE (SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL) IS ?2',[WARNING_SETTINGS[k],s.raw[k]]);
 ctx.tx.assert('SELECT 1 WHERE (SELECT COUNT(*) FROM families WHERE id IN '+FAMILY_AND_MERGED_SQL+')=?2 AND NOT EXISTS(SELECT 1 FROM families WHERE id IN '+FAMILY_AND_MERGED_SQL+' AND id NOT IN (SELECT value FROM json_each(?3)))',[s.id,s.members.length,JSON.stringify(s.members)]);
 ctx.tx.assert('SELECT 1 WHERE (SELECT COUNT(*) FROM '+W+' WHERE family_id IN '+FAMILY_AND_MERGED_SQL+')=?2 AND NOT EXISTS(SELECT 1 FROM '+W+' w WHERE family_id IN '+FAMILY_AND_MERGED_SQL+" AND NOT EXISTS(SELECT 1 FROM json_each(?3) j WHERE json_extract(j.value,'$.id')=w.id AND json_extract(j.value,'$.family_id')=w.family_id AND json_extract(j.value,'$.reschedule_warning_status')=w.reschedule_warning_status AND json_extract(j.value,'$.updated_at')=w.updated_at))",[s.id,s.rows.length,JSON.stringify(s.rows.map(r=>({id:r.id,family_id:r.family_id,reschedule_warning_status:r.reschedule_warning_status,updated_at:r.updated_at})))]);
}
const view=(r:WarningRow)=>({id:r.id,status:r.reschedule_warning_status,threshold:r.reschedule_warning_threshold,window_days:r.reschedule_warning_window_days,as_of:r.reschedule_warning_as_of,reviewed_at:r.reschedule_warning_reviewed_at});
export async function evaluateRescheduleWarning(env:LocalEnv,ctx:WarningCtx,input:unknown){
 const p=actor(env,ctx,true),s=await snapshot(ctx,p,exact(input,['fixture_key']).fixture_key),at=ctx.now.toISOString();
 const pending=s.rows.find(r=>r.reschedule_warning_status==='pending');
 if(s.optedOut||!s.active){
  if(pending){guard(ctx,p,s);ctx.tx.run('UPDATE '+W+" SET "+STATUS+"='cancelled',updated_at=?2 WHERE id=?1 AND "+STATUS+"='pending'",[pending.id,at],{entity:W,entityId:pending.id,action:'cancel',after:{status:'cancelled',reason:s.optedOut?'contact_opt_out':'inactive'}});await ctx.tx.commit();}
  return {outcome:'blocked' as const,warning:null};
 }
 if(pending)return {outcome:'pending' as const,warning:view(pending)};
 if(s.rows.some(r=>r.reschedule_warning_status==='cancelled'))return {outcome:'review_required' as const,warning:null};
 const reviewed=s.rows.reduce<string|null>((latest,r)=>r.reschedule_warning_reviewed_at!==null&&(latest===null||r.reschedule_warning_reviewed_at>latest)?r.reschedule_warning_reviewed_at:latest,null);
 if(s.rows.length>=100||s.rows.length>0&&reviewed===null)return conflict();
 if(!evaluateWarning(s.facts,at,s.config.threshold,s.config.windowDays,reviewed))return {outcome:'not_due' as const,warning:null};
 const id=ulid();guard(ctx,p,s);
 ctx.tx.run('INSERT INTO '+W+'(id,family_id,reschedule_warning_status,reschedule_warning_threshold,reschedule_warning_window_days,reschedule_warning_as_of,created_at,created_by,updated_at) VALUES(?1,?2,\'pending\',?3,?4,?5,?5,?6,?5)',[id,s.id,s.config.threshold,s.config.windowDays,at,ctx.tx.actor],{entity:W,entityId:id,action:'create',after:{status:'pending'}});
 await ctx.tx.commit();return {outcome:'pending' as const,warning:{id,status:'pending',threshold:s.config.threshold,window_days:s.config.windowDays,as_of:at,reviewed_at:null}};
}
export async function getRescheduleWarning(env:LocalEnv,ctx:WarningCtx,input:unknown){
 const p=actor(env,ctx,false),s=await snapshot(ctx,p,exact(input,['fixture_key']).fixture_key);if(s.optedOut||!s.active)return forbidden();
 const r=s.rows.find(r=>r.reschedule_warning_status==='pending')??[...s.rows].reverse().find(r=>r.reschedule_warning_status!=='superseded');if(!r)throw new ApiError('not_found','warning not found');return view(r);
}
export async function reviewRescheduleWarning(env:LocalEnv,ctx:WarningCtx,input:unknown){
 const p=actor(env,ctx,true),v=exact(input,['fixture_key','warning_id','expected_status','decision']);
 if(typeof v.warning_id!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(v.warning_id)||(v.expected_status!=='pending'&&v.expected_status!=='cancelled')||(v.decision!=='reviewed'&&v.decision!=='dismissed'))return invalid();
 const s=await snapshot(ctx,p,v.fixture_key),r=s.rows.find(x=>x.id===v.warning_id),at=ctx.now.toISOString();instant(at);
 if(s.optedOut||!s.active)return forbidden();
 if(!r||r.reschedule_warning_status!==v.expected_status||r.updated_at>at)return conflict();
 guard(ctx,p,s);ctx.tx.run('UPDATE '+W+' SET '+STATUS+'=?2,reschedule_warning_reviewed_by=?3,reschedule_warning_reviewed_at=?4,updated_at=?4 WHERE id=?1 AND '+STATUS+'=?5',[r.id,v.decision,p.userId,at,v.expected_status],{entity:W,entityId:r.id,action:v.decision,after:{status:v.decision}});
 await ctx.tx.commit();return view({...r,reschedule_warning_status:v.decision,reschedule_warning_reviewed_at:at,updated_at:at});
}

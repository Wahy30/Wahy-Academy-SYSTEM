import { ApiError,type Authorization } from '../../contracts/api';
import { scopeFor,type Permission } from '../../contracts/permissions';
import { cairoToday,CAIRO_TZ,zonedToUtc } from '../../shared/time';
import type { AcademicAccess,AcademicWindow } from '../subscriptions/academic-report-queries';
export interface AcademicCtx{db:D1Database;auth:Authorization;now:Date}
export const invalid=(message:string):never=>{throw new ApiError('validation',message);};
export const forbidden=():never=>{throw new ApiError('forbidden','academic report access denied');};
export const missing=():never=>{throw new ApiError('not_found','academic report not found');};
export function fields(v:unknown,allowed:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!allowed.includes(k)))return invalid('invalid academic report parameters');return v as Record<string,unknown>;}
export function ref(v:unknown):string{if(typeof v!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(v))return invalid('invalid report reference');return v;}
export function pageParams(v:Record<string,unknown>){const after=v.after===undefined?'':ref(v.after),limit=v.limit===undefined?25:v.limit;if(typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>50)return invalid('invalid report page');return {after,limit};}
export function windowOf(v:unknown,now:Date):AcademicWindow{
  if(typeof v!=='string'||!(/^\d{4}-(0[1-9]|1[0-2])$/).test(v)||v<'1001-01'||v>'9998-12'||!Number.isFinite(now.getTime()))return invalid('invalid report month');
  const today=cairoToday(now);if(v>today.slice(0,7))return invalid('future report month');
  const year=Number(v.slice(0,4)),m=Number(v.slice(5)),next=m===12?String(year+1)+'-01':String(year)+'-'+String(m+1).padStart(2,'0');
  return {month:v,today,from:zonedToUtc(v+'-01','00:00',CAIRO_TZ).toISOString(),to:zonedToUtc(next+'-01','00:00',CAIRO_TZ).toISOString(),now:now.toISOString()};
}
export async function academicActor(ctx:AcademicCtx,mode:'teacher'|'compare'|'cohort'):Promise<AcademicAccess>{
  const p=ctx.auth.principal;if(p.kind!=='user')return forbidden();const role=p.role;
  const office=role==='owner'||role==='admin';
  if(mode==='teacher'&&!office&&role!=='teacher'&&role!=='coordinator'||mode==='compare'&&!office||mode==='cohort'&&!office&&role!=='marketing')return forbidden();
  const perm:Permission=mode==='teacher'?'progressReports.read':'reports.read',expected=role==='teacher'?'own':'all';
  if(ctx.auth.permission!==perm||ctx.auth.scope!==expected||scopeFor(role,perm)!==expected||mode==='teacher'&&scopeFor(role,'subscriptions.read')!==expected)return forbidden();
  const user=await ctx.db.prepare('SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL').bind(p.userId,role).first();if(!user)return forbidden();
  if(role!=='teacher'&&role!=='owner'&&role!=='admin'&&role!=='coordinator'&&role!=='marketing')return forbidden();
  return {userId:p.userId,role};
}

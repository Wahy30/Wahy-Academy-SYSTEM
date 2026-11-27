import { ApiError,type Authorization } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import type { Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { LANGUAGES,type Language } from './draft-engine';
import { WEEKLY_REVISION_MAX } from './weekly-summary-settings';
export interface WeeklyCtx{db:D1Database;auth:Authorization;tx:Tx;now:Date}
export type WeeklyEnv=Pick<Env,'APP_ENV'|'DB'>;
export const weeklyForbidden=():never=>{throw new ApiError('forbidden','weekly summary access denied');};
export const weeklyInvalid=():never=>{throw new ApiError('validation','invalid weekly summary request');};
export const weeklyConflict=():never=>{throw new ApiError('conflict','weekly summary changed or unavailable');};
export const weeklyNotFound=():never=>{throw new ApiError('not_found','weekly summary unavailable');};
export const weeklyRateLimited=():never=>{throw new ApiError('rate_limited','weekly summary daily limit reached');};
export const WEEKLY_ACTOR_SQL='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
export function weeklyActor(env:WeeklyEnv,ctx:WeeklyCtx,write:boolean){
 const p=ctx.auth.principal;
 if(env.APP_ENV!=='local'||env.DB!==ctx.db||p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||ctx.auth.permission!=='reports.read'||ctx.auth.scope!=='all'||scopeFor(p.role,'reports.read')!=='all'||ctx.tx.actor!=='user:'+p.userId)return weeklyForbidden();
 if(!Number.isFinite(ctx.now.getTime())||(write&&ctx.tx.pending!==0))return weeklyConflict();
 return {userId:p.userId,role:p.role};
}
export type WeeklyActor=ReturnType<typeof weeklyActor>;
export function weeklyLanguage(v:unknown):Language{if(!LANGUAGES.includes(v as Language))return weeklyInvalid();return v as Language;}
export function weeklyRevision(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>WEEKLY_REVISION_MAX)return weeklyInvalid();return v;}

import { ApiError,type Authorization } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import type { Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { PRIORITY_REVISION_MAX } from './priority-settings';
export interface PriorityCtx{db:D1Database;auth:Authorization;tx:Tx;now:Date}
export type PriorityEnv=Pick<Env,'APP_ENV'|'DB'>;
export const priorityForbidden=():never=>{throw new ApiError('forbidden','priority suggestion access denied');};
export const priorityInvalid=():never=>{throw new ApiError('validation','invalid priority suggestion request');};
export const priorityConflict=():never=>{throw new ApiError('conflict','priority suggestion changed or unavailable');};
export const priorityNotFound=():never=>{throw new ApiError('not_found','priority suggestion unavailable');};
export const priorityRateLimited=():never=>{throw new ApiError('rate_limited','priority evaluation daily limit reached');};
export const PRIORITY_ACTOR_SQL='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
export function priorityActor(env:PriorityEnv,ctx:PriorityCtx,write:boolean){
 const p=ctx.auth.principal;
 if(env.APP_ENV!=='local'||env.DB!==ctx.db||p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||ctx.auth.permission!=='reports.read'||ctx.auth.scope!=='all'||scopeFor(p.role,'reports.read')!=='all'||ctx.tx.actor!=='user:'+p.userId)return priorityForbidden();
 if(!Number.isFinite(ctx.now.getTime())||(write&&ctx.tx.pending!==0))return priorityConflict();
 return {userId:p.userId,role:p.role};
}
export type PriorityActor=ReturnType<typeof priorityActor>;
export function priorityRevision(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>PRIORITY_REVISION_MAX)return priorityInvalid();return v;}

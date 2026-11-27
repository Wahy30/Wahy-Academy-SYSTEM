import { ApiError,type Authorization } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { scopeFor } from '../../contracts/permissions';
import { REVISION_MAX } from './draft-settings';
export interface DraftCtx{db:D1Database;auth:Authorization;tx:Tx;now:Date}
export type DraftEnv=Pick<Env,'APP_ENV'|'DB'>;
export const forbidden=():never=>{throw new ApiError('forbidden','assistant access denied');};
export const invalid=():never=>{throw new ApiError('validation','invalid assistant request');};
export const conflict=():never=>{throw new ApiError('conflict','assistant request changed or unavailable');};
export const notFound=():never=>{throw new ApiError('not_found','assistant draft unavailable');};
export const rateLimited=():never=>{throw new ApiError('rate_limited','assistant daily draft limit reached');};
export const ACTOR_SQL='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
export function draftActor(env:DraftEnv,ctx:DraftCtx,write:boolean){
 const p=ctx.auth.principal;
 if(env.APP_ENV!=='local'||env.DB!==ctx.db||p.kind!=='user'||!['owner','admin','sales','coordinator'].includes(p.role)||ctx.auth.permission!=='account.self'||ctx.auth.scope!=='all'||scopeFor(p.role,'account.self')!=='all'||ctx.tx.actor!=='user:'+p.userId)return forbidden();
 if(write&&ctx.tx.pending!==0)return conflict();
 if(!Number.isFinite(ctx.now.getTime()))return conflict();
 return {userId:p.userId,role:p.role,all:p.role==='owner'||p.role==='admin'};
}
export type DraftActor=ReturnType<typeof draftActor>;
export function draftId(v:unknown):string{if(typeof v!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v))return invalid();return v;}
export function revision(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>REVISION_MAX)return invalid();return v;}

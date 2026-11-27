import { ApiError } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import type { Env } from '../../worker/env';
import type { Ctx } from './service';
export const invalid=(s:string):never=>{throw new ApiError('validation',s);};
export const conflict=(s:string):never=>{throw new ApiError('conflict',s);};
export const forbidden=():never=>{throw new ApiError('forbidden','analytics access denied');};
export const ANALYTICS_ACTOR_SQL='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
export async function analyticsActor(env:Pick<Env,'APP_ENV'|'DB'>,ctx:Ctx,write=false){
 if(env.APP_ENV!=='local'||env.DB!==ctx.db)return forbidden();
 const p=ctx.auth.principal,perm=write?'adSpend.manage':'adSpend.read';
 if(p.kind!=='user'||!(write?['owner','marketing']:['owner','admin','marketing','sales']).includes(p.role)||ctx.auth.permission!==perm||ctx.auth.scope!=='all'||scopeFor(p.role,perm)!=='all'||ctx.tx.actor!=='user:'+p.userId)return forbidden();
 if(!await ctx.db.prepare(ANALYTICS_ACTOR_SQL).bind(p.userId,p.role).first())return forbidden();
 if(write){if(ctx.tx.pending!==0)return conflict('fresh analytics transaction required');ctx.tx.assert(ANALYTICS_ACTOR_SQL,[p.userId,p.role]);}
 return p;
}
export function fields(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))return invalid('invalid analytics parameters');return v as Record<string,unknown>;}
export const MONTHS=['2026-01','2026-02','2026-03'] as const;
export type AnalyticsMonth=(typeof MONTHS)[number];
export function month(v:unknown):AnalyticsMonth{if(!MONTHS.includes(v as AnalyticsMonth))return invalid('unsupported fictional analytics month');return v as AnalyticsMonth;}
export const GROUPS=['account','campaign','adset','ad','platform','objective','business'] as const;
export type AnalyticsGroup=(typeof GROUPS)[number];
export function group(v:unknown):AnalyticsGroup{if(!GROUPS.includes(v as AnalyticsGroup))return invalid('invalid analytics group');return v as AnalyticsGroup;}
export type AnalyticsAccount='usd'|'egp';
export function account(v:unknown):AnalyticsAccount{if(v!=='usd'&&v!=='egp')return invalid('one analytics account is required');return v;}
export function minor(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0)return conflict('invalid analytics aggregate');return v;}

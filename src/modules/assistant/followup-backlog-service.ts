import { ApiError,type Authorization } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import type { Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { exactFields } from './draft-engine';
import { BACKLOG_SETTINGS,backlogConfig,backlogConflict,protectBacklog,type BacklogRaw } from './followup-backlog-policy';
import { backlogFixture } from './followup-backlog-fixtures';
import { projectBacklog } from './followup-backlog-queries';
export interface BacklogCtx{db:D1Database;auth:Authorization;tx:Tx;now:Date}
type LocalEnv=Pick<Env,'APP_ENV'|'DB'>;
const forbidden=():never=>{throw new ApiError('forbidden','followup backlog access denied');};
export async function getFollowupBacklog(env:LocalEnv,ctx:BacklogCtx,input:unknown){
 const p=ctx.auth.principal;if(env.APP_ENV!=='local'||env.DB!==ctx.db||p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||ctx.auth.permission!=='reports.read'||ctx.auth.scope!=='all'||scopeFor(p.role,'reports.read')!=='all'||ctx.tx.actor!=='user:'+p.userId)return forbidden();
 if(!Number.isFinite(ctx.now.getTime()))return backlogConflict();
 const fixture=backlogFixture(exactFields(input,['fixture_key']).fixture_key),keys=Object.keys(BACKLOG_SETTINGS) as (keyof typeof BACKLOG_SETTINGS)[];
 const [live,settings]=await ctx.db.batch([
  ctx.db.prepare('SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL').bind(p.userId,p.role),
  ctx.db.prepare('SELECT '+keys.map((k,i)=>'(SELECT value_json FROM settings WHERE key=?'+(i+1)+' AND deleted_at IS NULL) AS "'+k+'"').join(',')).bind(...keys.map(k=>BACKLOG_SETTINGS[k]))
 ]);
 if(!live?.results?.length)return forbidden();const raw=settings?.results?.[0] as unknown as BacklogRaw|undefined;if(!raw)return backlogConflict();const config=backlogConfig(raw);if(!config.enabled)return forbidden();
 if(ctx.now.getTime()<Date.parse(fixture.asOf))return backlogConflict();
 return protectBacklog(await projectBacklog(ctx.db,fixture),fixture.asOf,config.shortDays,config.longDays);
}

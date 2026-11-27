import { ApiError,type Authorization } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import type { Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { exactFields } from './draft-engine';
import { RECOVERY_SETTINGS,recoveryConfig,recoveryConflict,protectRecovery,type RecoveryRaw } from './trial-recovery-policy';
import { recoveryFixture } from './trial-recovery-fixtures';
import { projectRecovery } from './trial-recovery-queries';
export interface RecoveryCtx{db:D1Database;auth:Authorization;tx:Tx;now:Date}
type LocalEnv=Pick<Env,'APP_ENV'|'DB'>;
const forbidden=():never=>{throw new ApiError('forbidden','trial recovery access denied');};
export async function getTrialRecovery(env:LocalEnv,ctx:RecoveryCtx,input:unknown){
 const p=ctx.auth.principal;if(env.APP_ENV!=='local'||env.DB!==ctx.db||p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||ctx.auth.permission!=='reports.read'||ctx.auth.scope!=='all'||scopeFor(p.role,'reports.read')!=='all'||ctx.tx.actor!=='user:'+p.userId)return forbidden();
 if(!Number.isFinite(ctx.now.getTime()))return recoveryConflict();
 const fixture=recoveryFixture(exactFields(input,['fixture_key']).fixture_key),keys=Object.keys(RECOVERY_SETTINGS) as (keyof typeof RECOVERY_SETTINGS)[];
 const [live,settings]=await ctx.db.batch([
  ctx.db.prepare('SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL').bind(p.userId,p.role),
  ctx.db.prepare('SELECT '+keys.map((k,i)=>'(SELECT value_json FROM settings WHERE key=?'+(i+1)+' AND deleted_at IS NULL) AS "'+k+'"').join(',')).bind(...keys.map(k=>RECOVERY_SETTINGS[k]))
 ]);
 if(!live?.results?.length)return forbidden();const raw=settings?.results?.[0] as unknown as RecoveryRaw|undefined;if(!raw)return recoveryConflict();const config=recoveryConfig(raw);if(!config.enabled)return forbidden();
 if(ctx.now.getTime()<Date.parse(fixture.asOf))return recoveryConflict();
 return protectRecovery(await projectRecovery(ctx.db,fixture),config.windowDays);
}

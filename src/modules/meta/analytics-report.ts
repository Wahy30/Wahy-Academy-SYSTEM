// Local synthetic analytics only, service seam, no routes, exports or provider.
import type { Env } from '../../worker/env';
import type { Ctx } from './service';
import { analyticsActor,fields,month,account,group,invalid } from './analytics-validation';
import { analyticsSnapshot } from './analytics-queries';
import { academicRelease } from './analytics-policy';
import { aggregateRows,type CostBasis } from './analytics-metrics';
import { FIXTURE } from './analytics-fixtures';
export async function readAdAnalytics(env:Pick<Env,'APP_ENV'|'DB'>,ctx:Ctx,input:unknown){
 const actor=await analyticsActor(env,ctx),v=fields(input,['month','account','group_by','cost_basis']),m=month(v.month),a=account(v.account),g=group(v.group_by);
 const b=v.cost_basis===undefined?'spend':v.cost_basis;if((b!=='spend'&&b!=='charged')||(b==='charged'&&a!=='egp'))return invalid('invalid analytics cost basis');
 const {leaves,minimum}=await analyticsSnapshot(ctx.db,actor,m,a),release=academicRelease(leaves,minimum);
 return {analytics_fixture_key:FIXTURE,analytics_month:m,analytics_account:a,analytics_currency:a==='usd'?'USD':'EGP',group_by:g,analytics_cost_basis:b as CostBasis,analytics_suppressed:!release,rows:aggregateRows(leaves,g,b,release)};
}

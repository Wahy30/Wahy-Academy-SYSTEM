// Local-only fake approval and execution. No address list, hashes of contact details, network or provider.
import type { Env } from '../../worker/env';
import type { Ctx } from '../families/service';
import { segmentActor,segmentRow } from './audience-segments';
import { fields,revision,invalid,forbidden,missing,conflict } from './audience-validation';
import { audienceRelease } from './audience-policy';
import { readAudienceSupport,audienceSupportArgs,AUDIENCE_EXPORT_GUARD } from '../families/audience-eligibility-queries';
import { FAKE_AUDIENCE_MAX } from './audience-settings';
export async function previewAudience(ctx:Ctx,id:unknown){
 const p=await segmentActor(ctx,'preview'),s=await segmentRow(ctx,id),r=await readAudienceSupport(ctx.db,p,s,ctx.now);
 if(!r)return missing();return audienceRelease(r);
}
export class FakeAudienceAdapter{
 attempts=0;acceptedCount=0;
 constructor(private readonly beforeRecheck:()=>Promise<void> = async()=>{},private failures=0){}
 async prepare(){this.attempts++;await this.beforeRecheck();if(this.failures>0){this.failures--;return false;}return true;}
 accept(){this.acceptedCount++;}
}
export async function simulateAudienceExport(env:Pick<Env,'APP_ENV'|'DB'>,ctx:Ctx,id:unknown,input:unknown,adapter:FakeAudienceAdapter){
 if(env.APP_ENV!=='local'||env.DB!==ctx.db||!(adapter instanceof FakeAudienceAdapter))return forbidden();
 const p=await segmentActor(ctx,'export'),v=fields(input,['approved','expected_revision','expected_count']),rev=revision(v.expected_revision),count=v.expected_count;
 if(v.approved!==true||typeof count!=='number'||!Number.isSafeInteger(count)||count<1)return invalid('explicit audience approval required');
 const s=await segmentRow(ctx,id);if(s.audience_revision!==rev)return conflict('audience draft changed; reload');
 const before=await readAudienceSupport(ctx.db,p,s,ctx.now,true);if(!before)return missing();
 const release=audienceRelease(before);if(release.audience_suppressed||before.candidate_count!==count||count>FAKE_AUDIENCE_MAX||typeof before.member_snapshot!=='string')return conflict('audience not eligible for fake export');
 if(!await adapter.prepare())return {status:'retryable' as const,delivery:'fake' as const};
 const after=await readAudienceSupport(ctx.db,p,s,ctx.now,true);
 if(!after||audienceRelease(after).audience_suppressed||after.minimum!==before.minimum||after.candidate_count!==count||after.member_snapshot!==before.member_snapshot)return conflict('audience changed; reload');
 ctx.tx.assert(AUDIENCE_EXPORT_GUARD,[...audienceSupportArgs(p,s,ctx.now,true),before.minimum,count,before.member_snapshot]);
 // The sole durable effect is a new draft revision plus an aggregate count audit. No member snapshot is persisted.
 ctx.tx.run('UPDATE segments SET audience_revision=audience_revision+1,updated_at=?2 WHERE id=?1 AND audience_revision=?3 AND deleted_at IS NULL',[s.id,ctx.now.toISOString(),rev],{entity:'segments',entityId:s.id,action:'fake_export',after:{count}});
 await ctx.tx.commit();adapter.accept();
 return {status:'accepted' as const,delivery:'fake' as const,audience_member_count:count,audience_revision:rev+1};
}

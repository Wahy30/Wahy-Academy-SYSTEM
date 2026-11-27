// Local only; no contact resolution, provider, network, message_log or reward operation.
import type { Env } from '../../worker/env';
import type { Ctx } from './service';
import { conflict,forbidden,fields,revision } from './referral-ask-validation';
import { referralActor,referralAsk,guardAsk,commitReferral } from './referral-ask-service';
import { FakeReferralBillingAdapter,billingStatus,checkReferralEligibility,guardReferralEligibility } from './referral-ask-planner';

export class FakeReferralDeliveryAdapter{
  private readonly accepted=new Set<string>();
  attempts=0;
  constructor(private failures=0){}
  get acceptedCount(){return this.accepted.size;}
  accept(key:string):'accepted'|'retryable'{this.attempts++;if(this.accepted.has(key))return 'accepted';if(this.failures>0){this.failures--;return 'retryable';}this.accepted.add(key);return 'accepted';}
}
export async function simulateReferralAsk(env:Pick<Env,'APP_ENV'|'DB'>,ctx:Ctx,askId:unknown,input:unknown,billing:FakeReferralBillingAdapter,delivery:FakeReferralDeliveryAdapter){
  if(env.APP_ENV!=='local'||env.DB!==ctx.db||!(billing instanceof FakeReferralBillingAdapter)||!(delivery instanceof FakeReferralDeliveryAdapter))return forbidden();
  const actor=await referralActor(ctx,true),a=await referralAsk(ctx,askId,true),v=fields(input,['expected_revision']),expected=revision(v.expected_revision),key='fake-referral:'+a.id;
  if(a.status==='asked'&&a.referral_delivery_kind==='fake'&&a.asked_by===actor.userId&&a.revision===expected+1){
    const receipt=await ctx.db.prepare("SELECT 1 FROM audit_log WHERE entity='referral_asks' AND entity_id=?1 AND actor=?2 AND action='fake_ask' AND json_extract(after_json,'$.from_revision')=?3 AND json_extract(after_json,'$.dedupe_key')=?4").bind(a.id,ctx.tx.actor,expected,key).first();
    if(receipt)return {status:'asked' as const,askId:a.id,askedAt:a.asked_at,delivery:'fake' as const};
  }
  guardAsk(ctx,a,expected);if(a.status!=='suggested'||!a.referral_trigger_ref_id)return conflict('referral suggestion unavailable');
  const c=await checkReferralEligibility(ctx.db,ctx.now,a.family_id,a.referral_trigger_ref_id,billing,a.id,true);
  if(!c.eligible||c.value.report.current_version!==a.referral_report_version||c.value.report.trigger_key!==a.referral_trigger_key)return conflict('referral suggestion unavailable');
  guardReferralEligibility(ctx.tx,c.value,a.id,true);
  if(await billingStatus(billing,a.family_id,ctx.now,c.value.graceDays)!=='clear')return conflict('referral suggestion unavailable');
  if(delivery.accept(key)==='retryable')return {status:'retryable' as const,askId:a.id,delivery:'fake' as const};
  const at=ctx.now.toISOString();
  ctx.tx.run("UPDATE referral_asks SET status='asked',asked_at=?2,asked_by=?3,referral_delivery_kind='fake',revision=revision+1,updated_at=?2 WHERE id=?1",[a.id,at,actor.userId],{entity:'referral_asks',entityId:a.id,action:'fake_ask',after:{status:'asked',revision:a.revision+1,from_revision:a.revision,dedupe_key:key,delivery:'fake'}});
  await commitReferral(ctx);return {status:'asked' as const,askId:a.id,askedAt:at,delivery:'fake' as const};
}

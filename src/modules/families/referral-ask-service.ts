import type { Ctx } from './service';
import { scopeFor } from '../../contracts/permissions';
import { ulid } from '../../shared/ulid';
import { scopeWhere,FAMILY_AND_MERGED_SQL } from './queries';
import { fields,id,revision,choice,STATES,METHODS,OUTCOMES,conflict,invalid,forbidden,missing,type Trigger } from './referral-ask-validation';
import { LIVE_FAMILY,currentConsent,scopedConsent,scopedAsk,ASK_REVISION_SQL,ASK_COLS,type AskRow } from './referral-ask-queries';
import type { HandlerTx } from '../../contracts/module';

// Local permission seam pending referralAsks.read/record contracts. Existing family grants AND explicit human role gate.
const ACTOR_SQL='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
export async function referralActor(ctx:Ctx,write=false){
  const p=ctx.auth.principal,permission=write?'families.write':'families.read';
  const roles=write?['owner','admin','sales']:['owner','admin','sales','coordinator'];
  if(p.kind!=='user'||!roles.includes(p.role)||ctx.auth.permission!==permission||scopeFor(p.role,permission)!==ctx.auth.scope||ctx.tx.actor!=='user:'+p.userId)return forbidden();
  if(!await ctx.db.prepare(ACTOR_SQL).bind(p.userId,p.role).first())return forbidden();
  if(write){if(ctx.tx.pending!==0)return conflict('fresh referral transaction required');ctx.tx.assert(ACTOR_SQL,[p.userId,p.role]);}return p;
}
export async function referralFamily(ctx:Ctx,familyId:string,write=false){
  const s=scopeWhere(ctx.auth,'f.assignee_id'),sql='SELECT f.id FROM families f WHERE f.id=? AND '+LIVE_FAMILY+' AND '+s.sql,params=[familyId,...s.params];
  if(!await ctx.db.prepare(sql).bind(...params).first())return missing();
  if(write)ctx.tx.assert(sql,params);
}
export async function referralAsk(ctx:Ctx,askId:unknown,write=false){
  const a=await scopedAsk(ctx.db,ctx.auth,id(askId));if(!a)return missing();
  if(write)await referralFamily(ctx,a.family_id,true);return a;
}
export function guardAsk(ctx:Ctx,a:AskRow,expected:unknown){
  if(revision(expected)!==a.revision)return conflict('referral ask changed');ctx.tx.assert(ASK_REVISION_SQL,[a.id,a.family_id,a.revision,a.status]);
}
export async function commitReferral(ctx:Ctx){try{await ctx.tx.commit();}catch(e){if(/family_closed|family_anonymized|UNIQUE constraint failed: referral_/i.test(String(e)))return conflict('referral changed; reload');throw e;}}
export async function recordReferralConsent(ctx:Ctx,familyId:unknown,input:unknown){
  const actor=await referralActor(ctx,true),f=id(familyId);await referralFamily(ctx,f,true);
  const v=fields(input,['expected_revision','referral_consent_state','referral_consent_method']),expected=revision(v.expected_revision,true),state=choice(v.referral_consent_state,STATES.filter(s=>s!=='unknown')),method=choice(v.referral_consent_method,METHODS),prior=await currentConsent(ctx.db,f),at=ctx.now.toISOString();
  if((prior?.revision??0)!==expected)return conflict('referral consent changed');
  if(prior){
    ctx.tx.assert('SELECT 1 FROM referral_contact_preferences WHERE id=?1 AND family_id=?2 AND revision=?3 AND deleted_at IS NULL',[prior.id,f,expected]);
    ctx.tx.run('UPDATE referral_contact_preferences SET referral_consent_state=?2,referral_consent_method=?3,recorded_at=?4,recorded_by=?5,revision=revision+1,updated_at=?4 WHERE id=?1',[prior.id,state,method,at,actor.userId],{entity:'referral_contact_preferences',entityId:prior.id,action:'record',after:{revision:expected+1,referral_consent_state:state,referral_consent_method:method}});
  }else{
    ctx.tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM referral_contact_preferences WHERE family_id=?1 AND deleted_at IS NULL)',[f]);const key=ulid();
    ctx.tx.run('INSERT INTO referral_contact_preferences(id,family_id,referral_consent_state,referral_consent_method,recorded_at,recorded_by,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?5,?7,?5)',[key,f,state,method,at,actor.userId,ctx.tx.actor],{entity:'referral_contact_preferences',entityId:key,action:'record',after:{revision:1,referral_consent_state:state,referral_consent_method:method}});
  }
  if(state==='withdrawn'||state==='declined')ctx.tx.run("UPDATE referral_asks SET status='cancelled',revision=revision+1,updated_at=?2 WHERE family_id IN "+FAMILY_AND_MERGED_SQL+" AND status='suggested' AND deleted_at IS NULL",[f,at],{entity:'referral_asks',entityId:f,action:'cancel_on_consent'});
  await commitReferral(ctx);const saved=await scopedConsent(ctx.db,ctx.auth,f);if(!saved)return missing();return {consent:saved.consent};
}
export async function readReferralConsent(ctx:Ctx,familyId:unknown){await referralActor(ctx);const f=id(familyId);const saved=await scopedConsent(ctx.db,ctx.auth,f);if(!saved)return missing();return saved;}
export async function readReferralAsk(ctx:Ctx,askId:unknown){await referralActor(ctx);return referralAsk(ctx,askId);}
export async function listReferralAsks(ctx:Ctx,familyId:unknown,input:unknown){
  await referralActor(ctx);const f=id(familyId);await referralFamily(ctx,f);const v=fields(input,['after','limit']),after=v.after===undefined?'':id(v.after),limit=v.limit===undefined?25:v.limit;
  if(typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>50)return invalid('invalid referral page');
  const s=scopeWhere(ctx.auth,'f.assignee_id'),rows=(await ctx.db.prepare('SELECT '+ASK_COLS+' FROM referral_asks a JOIN families f ON f.id=a.family_id WHERE a.family_id=? AND a.id>? AND a.deleted_at IS NULL AND '+LIVE_FAMILY+' AND '+s.sql+' ORDER BY a.id LIMIT ?').bind(f,after,...s.params,limit+1).all<AskRow>()).results,page=rows.slice(0,limit);
  return {rows:page,next_cursor:rows.length>limit?page[page.length-1]!.id:null};
}
export async function recordReferralOutcome(ctx:Ctx,askId:unknown,input:unknown){
  await referralActor(ctx,true);const a=await referralAsk(ctx,askId,true),v=fields(input,['expected_revision','referral_outcome']);guardAsk(ctx,a,v.expected_revision);if(a.status!=='asked'||a.referral_outcome!=='pending')return conflict('referral was not asked');
  const outcome=choice(v.referral_outcome,OUTCOMES),at=ctx.now.toISOString();
  ctx.tx.run("UPDATE referral_asks SET status='closed',referral_outcome=?2,revision=revision+1,updated_at=?3 WHERE id=?1",[a.id,outcome,at],{entity:'referral_asks',entityId:a.id,action:'record_outcome',after:{status:'closed',revision:a.revision+1,referral_outcome:outcome}});
  await commitReferral(ctx);return referralAsk(ctx,a.id);
}
// Internal stage helper only: caller must stage eligibility and idempotency guards first. No route.
export function stageReferralSuggestion(tx:HandlerTx,familyId:string,reportId:string,version:number,trigger:Exclude<Trigger,'manual'>,now:Date):string{
  const key=ulid(),at=now.toISOString();
  tx.run("INSERT INTO referral_asks(id,family_id,referral_trigger_key,referral_trigger_ref_id,referral_report_version,referral_outcome,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,'pending','suggested',?6,?7,?6)",[key,familyId,trigger,reportId,version,at,tx.actor],{entity:'referral_asks',entityId:key,action:'suggest',after:{status:'suggested',revision:1}});return key;
}

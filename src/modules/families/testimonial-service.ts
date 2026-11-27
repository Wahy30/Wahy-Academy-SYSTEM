import type { Ctx } from './service';
import { scopeFor } from '../../contracts/permissions';
import { ulid } from '../../shared/ulid';
import { TESTIMONIAL_SETTINGS,readTestimonialSettings } from './testimonial-settings';
import { fields,id,scope,revision,givenAt,quote,evidence,assertSafeQuote,invalid,conflict,forbidden,missing } from './testimonial-validation';
import { accessWhere,LIVE,HISTORY_SQL,CHILD_NAMES_SQL,LINEAGE_IDS_SQL,childNames,headOf,scopedTestimonial,testimonialView } from './testimonial-queries';

const ACTOR_SQL='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
export async function testimonialActor(ctx:Ctx,write=false){
  const p=ctx.auth.principal,perm=write?'consents.record':'consents.read';
  if(p.kind!=='user'||!(write?['owner','admin','sales']:['owner','admin','sales','marketing']).includes(p.role)||ctx.auth.permission!==perm||scopeFor(p.role,perm)!==ctx.auth.scope||ctx.tx.actor!=='user:'+p.userId)return forbidden();
  if(!await ctx.db.prepare(ACTOR_SQL).bind(p.userId,p.role).first())return forbidden();
  if(write){if(ctx.tx.pending!==0)return conflict('fresh testimonial transaction required');ctx.tx.assert(ACTOR_SQL,[p.userId,p.role]);}return p;
}
async function family(ctx:Ctx,f:string,write=false){
  const s=accessWhere(ctx.auth),sql='SELECT f.id FROM families f WHERE f.id=? AND '+LIVE+' AND '+s.sql,args=[f,...s.params];
  if(!await ctx.db.prepare(sql).bind(...args).first())return missing();if(write)ctx.tx.assert(sql,args);
}
export async function commitTestimonial(ctx:Ctx){try{await ctx.tx.commit();}catch(e){if(/testimonial_conflict|family_closed|family_anonymized|UNIQUE constraint failed: testimonial_consents/.test(String(e)))return conflict('testimonial changed; reload');throw e;}}
export async function readTestimonialHead(ctx:Ctx,familyId:unknown,scopeKey:unknown){
  await testimonialActor(ctx);if(ctx.auth.scope==='active_only')return forbidden();const f=id(familyId),s=scope(scopeKey);await family(ctx,f);
  const h=await headOf(ctx.db,f,s);return {previous_id:h?.id??null,previous_revision:h?.revision??0,state:h?.withdrawn_at?'withdrawn':h?.deleted_at?'suspended':h?'granted':'unknown'};
}
export async function recordTestimonialConsent(ctx:Ctx,familyId:unknown,input:unknown){
  const actor=await testimonialActor(ctx,true),f=id(familyId);await family(ctx,f,true);
  const v=fields(input,['scope','quote','evidence_ref','method','consent_given_at','previous_id','previous_revision']),s=scope(v.scope),prev=v.previous_id===null?null:id(v.previous_id),rev=revision(v.previous_revision);
  const h=await headOf(ctx.db,f,s);
  const lineage=(await ctx.db.prepare(LINEAGE_IDS_SQL).bind(f).all<{id:string}>()).results.map(r=>r.id);
  ctx.tx.assert('SELECT 1 WHERE (SELECT json_group_array(id) FROM ('+LINEAGE_IDS_SQL+'))=?2',[f,JSON.stringify(lineage)]);
  if((h?.id??null)!==prev||(h?.revision??0)!==rev||(h&&(!h.withdrawn_at&&!h.deleted_at||h.created_at>ctx.now.toISOString())))return conflict('withdraw current consent before a new grant; reload');
  // A grant request must carry the exact old head token; withdrawal increments it. Unique active scope prevents a concurrent grant.
  ctx.tx.assert('SELECT 1 WHERE (SELECT id FROM ('+HISTORY_SQL+')) IS ?3 AND COALESCE((SELECT revision FROM ('+HISTORY_SQL+')),0)=?4',[f,s,prev,rev]);
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM testimonial_consents WHERE family_id=?1 AND testimonial_scope_key=?2 AND withdrawn_at IS NULL AND deleted_at IS NULL)',[f,s]);
  const config=await readTestimonialSettings(ctx.db),text=quote(v.quote,config.values),ref=evidence(v.evidence_ref),method=v.method,at=ctx.now.toISOString(),given=givenAt(v.consent_given_at,ctx.now);
  if(typeof method!=='string'||!(config.values.methods as readonly string[]).includes(method))return invalid('testimonial consent method unavailable');
  // Fresh evidence for a re-grant in this scope; a historical token cannot silently authorize edited content.
  if(h&&given<(h.withdrawn_at??h.deleted_at??h.created_at))return invalid('consent predates withdrawal or suspension');
  const unusedEvidence='SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM testimonial_consents WHERE family_id=?1 AND testimonial_scope_key=?2 AND testimonial_evidence_ref=?3)';
  if(!await ctx.db.prepare(unusedEvidence).bind(f,s,ref).first())return conflict('new consent evidence required');
  ctx.tx.assert(unusedEvidence,[f,s,ref]);
  ctx.tx.assert("SELECT 1 WHERE (SELECT json_group_array(json_array(key,value_json)) FROM (SELECT key,value_json FROM settings WHERE deleted_at IS NULL AND key IN (SELECT value FROM json_each(?1)) ORDER BY key))=?2",[JSON.stringify(Object.values(TESTIMONIAL_SETTINGS)),JSON.stringify(config.rows.map(r=>[r.key,r.value_json]))]);
  if(config.values.rejectIdentifiers){
    const names=await childNames(ctx.db,f);assertSafeQuote(text,names.map(r=>r.name));
    ctx.tx.assert("SELECT 1 WHERE (SELECT json_group_array(json_array(id,name)) FROM ("+CHILD_NAMES_SQL+"))=?2",[f,JSON.stringify(names.map(n=>[n.id,n.name]))]);
  }
  const key=ulid();
  ctx.tx.run('INSERT INTO testimonial_consents(id,family_id,testimonial_scope_key,testimonial_quote_text,testimonial_evidence_ref,testimonial_method,consent_given_at,recorded_by,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?9)',[key,f,s,text,ref,method,given,actor.userId,at,ctx.tx.actor],{entity:'testimonial_consents',entityId:key,action:'grant',after:{revision:1,scope:s}});
  ctx.tx.emit('consent.testimonialGiven',{consentId:key,familyId:f,scope:s});await commitTestimonial(ctx);
  const saved=await scopedTestimonial(ctx.db,ctx.auth,key);if(!saved)return missing();return testimonialView(saved,ctx.auth);
}
export async function withdrawTestimonialConsent(ctx:Ctx,consentId:unknown,input:unknown){
  const actor=await testimonialActor(ctx,true),key=id(consentId),v=fields(input,['expected_revision']),rev=revision(v.expected_revision);
  const row=await scopedTestimonial(ctx.db,ctx.auth,key);if(!row)return missing();await family(ctx,row.family_id,true);
  if(row.withdrawn_at&&row.revision===rev+1)return testimonialView(row,ctx.auth);
  if(row.revision!==rev||row.withdrawn_at||!row.testimonial_scope_key)return conflict('testimonial changed; reload');
  ctx.tx.assert('SELECT 1 FROM testimonial_consents WHERE id=?1 AND family_id=?2 AND revision=?3 AND withdrawn_at IS NULL',[key,row.family_id,rev]);
  const at=ctx.now.toISOString();
  ctx.tx.run('UPDATE testimonial_consents SET withdrawn_at=?2,withdrawn_by=?3,revision=revision+1,updated_at=?2 WHERE id=?1',[key,at,actor.userId],{entity:'testimonial_consents',entityId:key,action:'withdraw',after:{revision:rev+1}});
  ctx.tx.emit('consent.testimonialWithdrawn',{consentId:key,familyId:row.family_id,scope:row.testimonial_scope_key});await commitTestimonial(ctx);
  const saved=await scopedTestimonial(ctx.db,ctx.auth,key);if(!saved)return missing();return testimonialView(saved,ctx.auth);
}
export async function readTestimonialConsent(ctx:Ctx,key:unknown){await testimonialActor(ctx);const row=await scopedTestimonial(ctx.db,ctx.auth,id(key));if(!row)return missing();return testimonialView(row,ctx.auth);}

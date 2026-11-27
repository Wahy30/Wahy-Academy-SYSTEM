import type { Ctx } from './service';
import { scopeFor } from '../../contracts/permissions';
import { ulid } from '../../shared/ulid';
import { fields,ref,revision,evidence,invalid,conflict,forbidden,missing } from '../conversations/audience-validation';
import { LIVE_AUDIENCE_FAMILY,AUDIENCE_HEAD_SQL,AUDIENCE_LINEAGE_SQL,audienceHead } from './audience-consent-queries';
const ACTOR='SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL';
async function family(ctx:Ctx,f:string,write=false){
 const p=ctx.auth.principal,perm=write?'families.write':'families.read';
 if(p.kind!=='user'||!['owner','admin','sales'].includes(p.role)||ctx.auth.permission!==perm||scopeFor(p.role,perm)!==ctx.auth.scope||ctx.tx.actor!=='user:'+p.userId)return forbidden();
 if(!await ctx.db.prepare(ACTOR).bind(p.userId,p.role).first())return forbidden();
 const sql='SELECT 1 FROM families f WHERE id=?1 AND '+LIVE_AUDIENCE_FAMILY+(p.role==='sales'?' AND assignee_id=?2':''),args=[f,...(p.role==='sales'?[p.userId]:[])];
 if(!await ctx.db.prepare(sql).bind(...args).first())return missing();
 if(write){if(ctx.tx.pending!==0)return conflict('fresh audience transaction required');ctx.tx.assert(ACTOR,[p.userId,p.role]);ctx.tx.assert(sql,args);}
 return p;
}
async function commit(ctx:Ctx){try{await ctx.tx.commit();}catch(e){if(/audience_conflict|family_closed|family_anonymized|UNIQUE constraint failed: audience_contact_preferences/.test(String(e)))return conflict('audience consent changed; reload');throw e;}}
export async function readAudienceConsent(ctx:Ctx,familyId:unknown){
 const f=ref(familyId);await family(ctx,f);const h=await audienceHead(ctx.db,f);
 const lineage=(await ctx.db.prepare(AUDIENCE_LINEAGE_SQL).bind(f).all<{id:string}>()).results;
 return {previous_id:h?.id??null,previous_revision:h?.audience_revision??0,lineage_count:lineage.length,state:h?.deleted_at?'unknown':h?.audience_consent_state??'unknown'};
}
export async function grantAudienceConsent(ctx:Ctx,familyId:unknown,input:unknown){
 const f=ref(familyId),p=await family(ctx,f,true),v=fields(input,['purpose','method','evidence_ref','previous_id','previous_revision','lineage_count']);
 if(v.purpose!=='marketing_audience'||(v.method!=='form'&&v.method!=='whatsapp'))return invalid('explicit marketing audience consent required');
 const e=evidence(v.evidence_ref),prior=v.previous_id===null?null:ref(v.previous_id),rev=revision(v.previous_revision,true),h=await audienceHead(ctx.db,f),at=ctx.now.toISOString();
 if((h?.id??null)!==prior||(h?.audience_revision??0)!==rev||(h?.audience_consent_state==='granted'&&!h.deleted_at))return conflict('audience consent changed; reload');
 const lineage=(await ctx.db.prepare(AUDIENCE_LINEAGE_SQL).bind(f).all<{id:string}>()).results.map(x=>x.id);
 if(revision(v.lineage_count)!==lineage.length)return conflict('family lineage changed; reload');
 ctx.tx.assert('SELECT 1 WHERE (SELECT json_group_array(id) FROM ('+AUDIENCE_LINEAGE_SQL+'))=?2',[f,JSON.stringify(lineage)]);
 ctx.tx.assert('SELECT 1 WHERE (SELECT id FROM ('+AUDIENCE_HEAD_SQL+')) IS ?2 AND COALESCE((SELECT audience_revision FROM ('+AUDIENCE_HEAD_SQL+')),0)=?3',[f,prior,rev]);
 const unused='SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM audience_contact_preferences WHERE family_id=?1 AND audience_consent_evidence_ref=?2)';
 if(!await ctx.db.prepare(unused).bind(f,e).first())return conflict('new consent evidence required');ctx.tx.assert(unused,[f,e]);
 const id=ulid();
 ctx.tx.run("INSERT INTO audience_contact_preferences(id,family_id,audience_consent_state,audience_consent_method,audience_consent_evidence_ref,audience_purpose_key,audience_recorded_at,audience_recorded_by,created_at,created_by,updated_at) VALUES(?1,?2,'granted',?3,?4,'marketing_audience',?5,?6,?5,?7,?5)",[id,f,v.method,e,at,p.userId,ctx.tx.actor],{entity:'audience_contact_preferences',entityId:id,action:'grant',after:{count:1}});
 await commit(ctx);return {previous_id:id,previous_revision:1,lineage_count:lineage.length,state:'granted' as const};
}
export async function withdrawAudienceConsent(ctx:Ctx,familyId:unknown,input:unknown){
 const f=ref(familyId),p=await family(ctx,f,true),v=fields(input,['expected_id','expected_revision']),id=ref(v.expected_id),rev=revision(v.expected_revision),h=await audienceHead(ctx.db,f);
 if(!h||h.id!==id||h.deleted_at)return conflict('audience consent changed; reload');
 if(h.audience_consent_state==='withdrawn'&&h.audience_revision===rev+1)return {previous_id:id,previous_revision:rev+1,state:'withdrawn' as const};
 if(h.audience_revision!==rev||h.audience_consent_state!=='granted')return conflict('audience consent changed; reload');
 ctx.tx.assert("SELECT 1 FROM audience_contact_preferences WHERE id=?1 AND family_id=?2 AND audience_revision=?3 AND deleted_at IS NULL AND audience_consent_state='granted'",[id,f,rev]);
 const at=ctx.now.toISOString();
 ctx.tx.run("UPDATE audience_contact_preferences SET audience_consent_state='withdrawn',audience_withdrawn_at=?2,audience_withdrawn_by=?3,audience_revision=audience_revision+1,updated_at=?2 WHERE id=?1",[id,at,p.userId],{entity:'audience_contact_preferences',entityId:id,action:'withdraw',after:{count:1}});
 await commit(ctx);return {previous_id:id,previous_revision:rev+1,state:'withdrawn' as const};
}

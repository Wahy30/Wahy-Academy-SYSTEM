import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { recordTestimonialConsent,withdrawTestimonialConsent,readTestimonialConsent,readTestimonialHead } from '../src/modules/families/testimonial-service';
import { TESTIMONIAL_SETTINGS } from '../src/modules/families/testimonial-settings';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
import { PERSONAL_FIELDS,findPersonalKey } from '../src/worker/personal-fields';
import { createCard,req } from './support/families-harness';
import { ctx,resetTestimonials,payload,rows,setting,token,NOW } from './support/testimonial-consents-harness';
const grant=(f:string,over:Record<string,unknown>={})=>recordTestimonialConsent(ctx(),f,{...payload,...over});
describe('testimonial foundation (fictional only)',()=>{
  beforeEach(resetTestimonials,60000);
  it('TST-001 consent requires exact text, date, scope, method and evidence; event only IDs and scope',async()=>{
    const f=(await createCard('+12125550101')).family.id;
    expect(await readTestimonialHead(ctx('sales',false),f,'ads')).toEqual({previous_id:null,previous_revision:0,state:'unknown'});
    const r=await grant(f);expect(r).toMatchObject({state:'granted',revision:1,testimonial_quote_text:payload.quote,testimonial_scope_key:'ads'});
    expect(await rows("SELECT payload_json FROM events WHERE name='consent.testimonialGiven'")).toEqual([{payload_json:JSON.stringify({consentId:r.id,familyId:f,scope:'ads'})}]);
    await expect(grant(f,{scope:'website',method:'call'})).rejects.toMatchObject({code:'validation'});
    await expect(grant(f,{scope:'website',quote:'x'.repeat(1001)})).rejects.toMatchObject({code:'validation'});
    await expect(grant(f,{scope:'website',consent_given_at:'2099-01-01T00:00:00.000Z'})).rejects.toMatchObject({code:'validation'});
    await setting(TESTIMONIAL_SETTINGS.methods,['call']);await setting(TESTIMONIAL_SETTINGS.maxLength,10);
    await expect(grant(f,{scope:'website',method:'call'})).rejects.toMatchObject({code:'validation'});
    expect(await grant(f,{scope:'website',method:'call',quote:'Helpful'})).toMatchObject({state:'granted'});
  });
  it('TST-002 rejects identifiers before any row, audit or event; rechecks child-name race',async()=>{
    const f=(await createCard('+12125550101')).family.id;
    expect((await req('POST','/families/'+f+'/children','admin',{name:'Fake Child Example'})).status).toBe(201);
    const before=await rows('SELECT id FROM audit_log ORDER BY id');
    for(const text of ['Call +1 (212) 555-0101','Email fake@example.test','Call ٠١٢٣٤٥٦٧٨٩٠','Thanks FAKE CHILD EXAMPLE','Fake-Child Example'])await expect(grant(f,{quote:text})).rejects.toMatchObject({code:'validation'});
    expect(await rows('SELECT id FROM testimonial_consents')).toEqual([]);expect(await rows('SELECT id FROM audit_log ORDER BY id')).toEqual(before);
    const c=ctx(),commit=c.tx.commit.bind(c.tx);
    c.tx.commit=async()=>{await env.DB.prepare("UPDATE children SET name='The classes are helpful' WHERE family_id=?1").bind(f).run();return commit();};
    await expect(recordTestimonialConsent(c,f,payload)).rejects.toMatchObject({code:'conflict'});
    expect(await rows('SELECT id FROM testimonial_consents')).toEqual([]);
  });
  it('TST-003 withdrawn consent wins over stale concurrent grant; edited text needs explicit new consent',async()=>{
    const f=(await createCard('+12125550101')).family.id,r=await grant(f);
    const stale={quote:'A new quote',previous_id:r.id,previous_revision:1};
    const [w,g]=await Promise.allSettled([withdrawTestimonialConsent(ctx(),r.id,{expected_revision:1}),grant(f,stale)]);
    expect(w.status).toBe('fulfilled');expect(g.status).toBe('rejected');
    expect(await readTestimonialConsent(ctx('sales',false),r.id)).toMatchObject({state:'withdrawn',revision:2,testimonial_quote_text:payload.quote});
    await expect(grant(f,stale)).rejects.toMatchObject({code:'conflict'});
    await expect(grant(f,{...stale,previous_revision:2})).rejects.toMatchObject({code:'conflict'});
    const next=await grant(f,{...stale,previous_revision:2,evidence_ref:'fake_evidence_2'});expect(next.id).not.toBe(r.id);
    expect(await readTestimonialHead(ctx('sales',false),f,'ads')).toMatchObject({previous_id:next.id,previous_revision:1,state:'granted'});
    await expect(env.DB.prepare("UPDATE testimonial_consents SET testimonial_quote_text='Edited',revision=revision+1 WHERE id=?1").bind(next.id).run()).rejects.toThrow(/testimonial_conflict/);
    await expect(env.DB.prepare('INSERT OR REPLACE INTO testimonial_consents SELECT * FROM testimonial_consents WHERE id=?1').bind(next.id).run()).rejects.toThrow(/testimonial_conflict/);
    await expect(env.DB.prepare('DELETE FROM testimonial_consents WHERE id=?1').bind(next.id).run()).rejects.toThrow(/testimonial append-only/);
    expect(await rows("SELECT id FROM audit_log WHERE entity='testimonial_consents' AND action='grant'")).toHaveLength(2);
  });
  it('TST-004 concurrent first grant only one winner; sales own, marketing active only, no evidence returned',async()=>{
    const f=(await createCard('+12125550101')).family.id,other=(await createCard('+12125550102',{assignee_id:'u_sales2'})).family.id;
    const r=await Promise.allSettled([grant(f),grant(f)]);expect(r.map(x=>x.status).sort()).toEqual(['fulfilled','rejected']);
    const saved=(await rows<{id:string}>('SELECT id FROM testimonial_consents'))[0]!;
    await expect(grant(other)).rejects.toMatchObject({code:'not_found'});
    const mk=await readTestimonialConsent(ctx('marketing',false),saved.id);expect(mk).toMatchObject({testimonial_quote_text:payload.quote,scope:'ads',state:'granted'});expect(mk).not.toHaveProperty('testimonial_evidence_ref');expect(mk).not.toHaveProperty('family_id');
    await expect(recordTestimonialConsent(ctx('marketing',false),f,payload)).rejects.toMatchObject({code:'forbidden'});
    await withdrawTestimonialConsent(ctx(),saved.id,{expected_revision:1});
    await expect(readTestimonialConsent(ctx('marketing',false),saved.id)).rejects.toMatchObject({code:'not_found'});
  });
  it('TST-005 merge suspends both cards, anonymize clears all four personal columns and blocks restoration',async()=>{
    const a=(await createCard('+12125550101')).family.id,b=(await createCard('+12125550102')).family.id,ra=await grant(a),rb=await grant(b);
    expect((await req('POST','/families/'+a+'/merge','admin',{source_family_id:b,expected_updated_at:await token(a),source_expected_updated_at:await token(b)})).status).toBe(200);
    for(const r of [ra,rb]){await expect(readTestimonialConsent(ctx('marketing',false),r.id)).rejects.toMatchObject({code:'not_found'});expect(await readTestimonialConsent(ctx('admin',false),r.id)).toMatchObject({family_id:a,state:'suspended'});}
    expect((await req('POST','/families/'+a+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await token(a)})).status).toBe(200);
    expect(await rows('SELECT testimonial_scope_key,testimonial_quote_text,testimonial_evidence_ref,testimonial_method FROM testimonial_consents')).toEqual(Array.from({length:2},()=>({testimonial_scope_key:null,testimonial_quote_text:null,testimonial_evidence_ref:null,testimonial_method:null})));
    await expect(env.DB.prepare("UPDATE testimonial_consents SET testimonial_quote_text='Restored',revision=revision+1 WHERE id=?1").bind(ra.id).run()).rejects.toThrow(/family_anonymized/);
  });
  it('TST-006 personal registry collision check and no text/evidence in audit or events',async()=>{
    const f=(await createCard('+12125550101')).family.id;await grant(f);
    const r=PRIVACY_REGISTRY.testimonial_consents!;
    expect(r.other.filter(k=>PERSONAL_FIELDS.includes(k))).toEqual([]);
    for(const k of Object.keys(r.personal)){expect(k.startsWith('testimonial_')).toBe(true);expect(r.personal[k]).toEqual({cleared:'null',guarded:true});expect(findPersonalKey({nested:[{[k]:'Fake'}]})).toBe('$.nested[0].'+k);}
    for(const [name,other] of Object.entries(PRIVACY_REGISTRY)){if(name==='testimonial_consents')continue;expect(Object.keys(r.personal).filter(k=>other.other.includes(k))).toEqual([]);expect(r.other.filter(k=>Object.keys(other.personal).includes(k))).toEqual([]);}
    expect(JSON.stringify(await rows("SELECT after_json,before_json FROM audit_log WHERE entity='testimonial_consents'"))).not.toContain(payload.quote);
    expect(JSON.stringify(await rows("SELECT payload_json FROM events WHERE name LIKE 'consent.testimonial%'"))).not.toContain(payload.evidence_ref);
  });
});

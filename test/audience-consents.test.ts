import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { grantAudienceConsent,readAudienceConsent,withdrawAudienceConsent } from '../src/modules/families/audience-consent-service';
import { createAudienceSegment } from '../src/modules/conversations/audience-segments';
import { ctx,grantInput,family,rows,resetAudience,req,token } from './support/audience-harness';
describe('audience consent and fixed filters (fictional)',()=>{
 beforeEach(resetAudience,60000);
 it('AUD-001 explicit separate purpose, unknown default, withdrawal and fresh evidence',async()=>{
  const f=await family('+447700900100',{},false);
  expect(await readAudienceConsent(ctx('admin','families.read'),f)).toEqual({previous_id:null,previous_revision:0,lineage_count:1,state:'unknown'});
  await expect(grantAudienceConsent(ctx(),f,{...grantInput,purpose:'testimonial'})).rejects.toMatchObject({code:'validation'});
  const r=await grantAudienceConsent(ctx(),f,grantInput);
  expect(r.state).toBe('granted');
  await withdrawAudienceConsent(ctx(),f,{expected_id:r.previous_id,expected_revision:1});
  await expect(grantAudienceConsent(ctx(),f,grantInput)).rejects.toMatchObject({code:'conflict'});
  await expect(grantAudienceConsent(ctx(),f,{...grantInput,previous_id:r.previous_id,previous_revision:2})).rejects.toMatchObject({code:'conflict'});
  expect(await grantAudienceConsent(ctx(),f,{...grantInput,evidence_ref:'fake_new_evidence',previous_id:r.previous_id,previous_revision:2})).toMatchObject({state:'granted'});
  expect(await rows('SELECT id FROM testimonial_consents')).toEqual([]);expect(await rows('SELECT id FROM referral_contact_preferences')).toEqual([]);
 });
 it('AUD-002 stale concurrent grant loses, active grant unique and append-only',async()=>{
  const f=await family('+447700900100',{},false);
  const both=await Promise.allSettled([grantAudienceConsent(ctx(),f,grantInput),grantAudienceConsent(ctx(),f,grantInput)]);
  expect(both.map(x=>x.status).sort()).toEqual(['fulfilled','rejected']);
  const r=await readAudienceConsent(ctx('admin','families.read'),f);
  const pair=await Promise.allSettled([withdrawAudienceConsent(ctx(),f,{expected_id:r.previous_id,expected_revision:1}),grantAudienceConsent(ctx(),f,{...grantInput,previous_id:r.previous_id,previous_revision:1,evidence_ref:'fake_new'})]);
  expect(pair.map(x=>x.status)).toEqual(['fulfilled','rejected']);
  await expect(env.DB.prepare('DELETE FROM audience_contact_preferences WHERE family_id=?1').bind(f).run()).rejects.toThrow(/audience append-only/);
 });
 it('AUD-003 merge suspends both grants, erase nulls private fields and prevents restoration',async()=>{
  const a=await family('+447700900100'),b=await family('+447700900101');
  expect((await req('POST','/families/'+a+'/merge','admin',{source_family_id:b,expected_updated_at:await token(a),source_expected_updated_at:await token(b)})).status).toBe(200);
  const merged=await readAudienceConsent(ctx('admin','families.read'),a);expect(merged).toMatchObject({state:'unknown',lineage_count:2});
  await expect(grantAudienceConsent(ctx(),a,{...grantInput,previous_id:merged.previous_id,previous_revision:merged.previous_revision,evidence_ref:'fake_reconfirm'})).rejects.toMatchObject({code:'conflict'});
  expect(await rows('SELECT family_id FROM audience_contact_preferences')).toEqual([{family_id:a},{family_id:a}]);
  expect((await req('POST','/families/'+a+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await token(a)})).status).toBe(200);
  expect(await rows('SELECT audience_consent_state,audience_consent_method,audience_consent_evidence_ref FROM audience_contact_preferences')).toEqual(Array.from({length:2},()=>({audience_consent_state:null,audience_consent_method:null,audience_consent_evidence_ref:null})));
  await expect(env.DB.prepare("UPDATE audience_contact_preferences SET audience_consent_evidence_ref='Fake restore' WHERE family_id=?1").bind(a).run()).rejects.toThrow(/family_anonymized/);
 });
 it('AUD-004 role scope and strict enum-only single-filter drafts',async()=>{
  const f=await family('+447700900100',{assignee_id:'u_sales2'},false);
  await expect(grantAudienceConsent(ctx('sales'),f,grantInput)).rejects.toMatchObject({code:'not_found'});
  await expect(grantAudienceConsent(ctx('marketing','families.read'),f,grantInput)).rejects.toMatchObject({code:'forbidden'});
  const draft=(key:unknown,value:unknown)=>createAudienceSegment(ctx('marketing','broadcasts.draft'),{filter_key:key,filter_value:value});
  expect(await draft('stage_is','qualified')).toMatchObject({audience_segment_key:'global'});
  expect(await createAudienceSegment(ctx('sales','broadcasts.draft'),{filter_key:'source_is',filter_value:'website'})).toMatchObject({audience_segment_key:'own'});
  for(const [key,value] of [['child_age','7'],['confirmed_payer','yes'],['source_is','free text'],['paused_since','31'],['stage_is',"' OR 1=1"],['__proto__','yes']])await expect(draft(key,value)).rejects.toMatchObject({code:'validation'});
  await expect(createAudienceSegment(ctx('admin','broadcasts.draft'),{filter_key:'stage_is',filter_value:'qualified',filters:[]})).rejects.toMatchObject({code:'validation'});
 });
 it('AUD-005 audit payloads only counts and no evidence or filter text',async()=>{
  const f=await family(),s=await createAudienceSegment(ctx('admin','broadcasts.draft'),{filter_key:'stage_is',filter_value:'qualified'});expect(s.audience_revision).toBe(1);
  const logs=await rows<{after_json:string}>("SELECT after_json FROM audit_log WHERE entity IN ('audience_contact_preferences','segments')");
  expect(logs).toHaveLength(2);expect(logs.map(x=>JSON.parse(x.after_json))).toEqual([{count:1},{count:1}]);
 });
});

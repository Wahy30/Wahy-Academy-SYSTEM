import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { recordReferralConsent,readReferralConsent,readReferralAsk,recordReferralOutcome } from '../src/modules/families/referral-ask-service';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
import { PERSONAL_FIELDS,findPersonalKey } from '../src/worker/personal-fields';
import { scrubValue,REDACTED } from '../src/worker/audit-redaction';
import { req,createCard } from './support/families-harness';
import { resetReferralFixtures,referralCtx,reportFixture,seedAsk,rows,snapshot,token,NOW } from './support/referral-asks-harness';

const consent=(id:string,state='granted',rev=0)=>recordReferralConsent(referralCtx(),id,{expected_revision:rev,referral_consent_state:state,referral_consent_method:'call'});
describe('referral foundation (fictional)',()=>{
  beforeEach(resetReferralFixtures);
  it('REF-001 scoped consent revision, role and input checks; no generic consent or reward field',async()=>{
    const f=await createCard('+447700900100'),id=f.family.id;
    expect(await readReferralConsent(referralCtx('sales',false),id)).toEqual({consent:null,effective:'unknown'});
    const granted=await consent(id);expect(granted).toMatchObject({consent:{referral_consent_state:'granted',revision:1,recorded_by:'u_sales'},effective:'granted'});
    expect(granted).toEqual(await readReferralConsent(referralCtx('sales',false),id));
    const before=await snapshot();
    await expect(consent(id,'withdrawn',0)).rejects.toMatchObject({code:'conflict'});
    await expect(recordReferralConsent(referralCtx(),id,{expected_revision:1,referral_consent_state:'granted',referral_consent_method:'call',reward_value:null})).rejects.toMatchObject({code:'validation'});
    await expect(readReferralConsent(referralCtx('sales',false,'u_sales2'),id)).rejects.toMatchObject({code:'not_found'});
    await expect(readReferralConsent(referralCtx('marketing',false),id)).rejects.toMatchObject({code:'forbidden'});
    expect((await readReferralConsent(referralCtx('coordinator',false),id)).effective).toBe('granted');
    expect(await snapshot()).toEqual(before);
  });
  it('REF-002 concurrent consent create has one winner; stale revision and role revoked at commit fail closed',async()=>{
    const f=await createCard('+447700900100'),id=f.family.id;
    const r=await Promise.allSettled([consent(id),consent(id,'declined')]);expect(r.map(x=>x.status).sort()).toEqual(['fulfilled','rejected']);
    expect(await rows('SELECT revision FROM referral_contact_preferences')).toEqual([{revision:1}]);
    const ctx=referralCtx(),before=await snapshot(),commit=ctx.tx.commit.bind(ctx.tx);ctx.tx.commit=async()=>{await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_sales'").run();return commit();};
    await expect(recordReferralConsent(ctx,id,{expected_revision:1,referral_consent_state:'withdrawn',referral_consent_method:'call'})).rejects.toMatchObject({code:'conflict'});
    expect(await snapshot()).toEqual(before);
  });
  it('REF-003 withdrawn consent cancels suggestion; closed outcomes require an asked record',async()=>{
    const f=await reportFixture(),ask=await seedAsk(f.familyId,f.reportId);await consent(f.familyId);
    await expect(recordReferralOutcome(referralCtx(),ask,{expected_revision:1,referral_outcome:'referred'})).rejects.toMatchObject({code:'conflict'});
    const withdrawn=await consent(f.familyId,'withdrawn',1);
    expect(withdrawn).toMatchObject({consent:{referral_consent_state:'withdrawn',revision:2},effective:'withdrawn'});
    expect(withdrawn).toEqual(await readReferralConsent(referralCtx('sales',false),f.familyId));
    expect(await readReferralAsk(referralCtx('sales',false),ask)).toMatchObject({status:'cancelled',revision:2});
  });
  it('REF-004 real merge preserves restrictive consent and history, cancels open work; erasure clears every private field',async()=>{
    const a=await reportFixture('+447700900100'),b=await reportFixture('+447700900101');
    const ak=await seedAsk(a.familyId,a.reportId),bk=await seedAsk(b.familyId,b.reportId);await consent(a.familyId);await consent(b.familyId,'declined');
    const merged=await req('POST','/families/'+a.familyId+'/merge','admin',{source_family_id:b.familyId,expected_updated_at:await token(a.familyId),source_expected_updated_at:await token(b.familyId)});
    expect(merged.status).toBe(200);
    expect(await rows('SELECT family_id,status FROM referral_asks ORDER BY id')).toEqual([{family_id:a.familyId,status:'cancelled'},{family_id:a.familyId,status:'cancelled'}]);
    expect((await readReferralConsent(referralCtx('sales',false),a.familyId)).effective).toBe('declined');
    expect(await rows('SELECT COUNT(*) AS n FROM referral_contact_preferences WHERE family_id=?1 AND deleted_at IS NULL',a.familyId)).toEqual([{n:1}]);
    expect((await req('POST','/families/'+a.familyId+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await token(a.familyId)})).status).toBe(200);
    for(const t of ['referral_asks','referral_contact_preferences']){const keys=Object.keys(PRIVACY_REGISTRY[t]!.personal);expect(await rows('SELECT '+keys.join(',')+' FROM '+t)).toEqual(Array.from({length:2},()=>Object.fromEntries(keys.map(k=>[k,null]))));}
    await expect(readReferralAsk(referralCtx('sales',false),ak)).rejects.toMatchObject({code:'not_found'});
    await expect(env.DB.prepare("UPDATE referral_asks SET referral_outcome='referred' WHERE id=?1").bind(bk).run()).rejects.toThrow(/family_anonymized/);
    await expect(env.DB.prepare("UPDATE referral_contact_preferences SET referral_consent_state='granted' WHERE family_id=?1").bind(a.familyId).run()).rejects.toThrow(/family_anonymized/);
  });
  it('REF-005 all new personal keys prefixed and no global registry classification collisions',()=>{
    for(const table of ['referral_asks','referral_contact_preferences']){
      const r=PRIVACY_REGISTRY[table]!;expect(r.other.filter(k=>PERSONAL_FIELDS.includes(k))).toEqual([]);
      for(const k of Object.keys(r.personal)){expect(k.startsWith('referral_')).toBe(true);expect(r.personal[k]).toEqual({cleared:'null',guarded:true});expect(findPersonalKey({nested:[{[k]:'Fake'}]})).toBe('$.nested[0].'+k);expect(scrubValue({[k]:'Fake'},new Set(PERSONAL_FIELDS))).toEqual({[k]:REDACTED});}
      for(const [name,other] of Object.entries(PRIVACY_REGISTRY)){if(name===table)continue;expect(Object.keys(r.personal).filter(k=>other.other.includes(k))).toEqual([]);expect(r.other.filter(k=>Object.keys(other.personal).includes(k))).toEqual([]);}
    }
    expect(findPersonalKey({level_key:'beginner'})).toBeNull();
  });
});

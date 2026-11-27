import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createAudienceSegment,segmentRow } from '../src/modules/conversations/audience-segments';
import { previewAudience,simulateAudienceExport,FakeAudienceAdapter } from '../src/modules/conversations/audience-usage';
import { AUDIENCE_MIN_SETTING } from '../src/modules/conversations/audience-settings';
import { readAudienceSupport } from '../src/modules/families/audience-eligibility-queries';
import { grantAudienceConsent,readAudienceConsent,withdrawAudienceConsent } from '../src/modules/families/audience-consent-service';
import { recordTestimonialConsent } from '../src/modules/families/testimonial-service';
import { recordReferralConsent } from '../src/modules/families/referral-ask-service';
import { ctx as testimonialCtx,payload } from './support/testimonial-consents-harness';
import { referralCtx } from './support/referral-asks-harness';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
import { PERSONAL_FIELDS } from '../src/worker/personal-fields';
import { ctx,family,seedFamilies,rows,resetAudience,setting,req,token,grantInput,NOW } from './support/audience-harness';
const mk=()=>ctx('marketing','broadcasts.draft'),admin=()=>ctx('admin','broadcasts.approve'),local=()=>({DB:env.DB,APP_ENV:'local' as const});
const draft=async(key='stage_is',value='qualified')=>(await createAudienceSegment(mk(),{filter_key:key,filter_value:value})).id;
const preview=(id:string)=>previewAudience(mk(),id);
const use=(id:string,d:FakeAudienceAdapter,rev=1,count=20)=>simulateAudienceExport(local(),admin(),id,{approved:true,expected_revision:rev,expected_count:count},d);
const withdraw=async(f:string)=>{const h=await readAudienceConsent(ctx('admin','families.read'),f);return withdrawAudienceConsent(ctx(),f,{expected_id:h.previous_id,expected_revision:h.previous_revision});};
async function setStage(f:string){await env.DB.prepare("UPDATE families SET stage_key='qualified',source_key='whatsapp_ad' WHERE id=?1").bind(f).run();}
async function contact(f:string,phone:string){await env.DB.prepare("INSERT INTO family_contacts(id,family_id,phone_e164,relation,created_at,updated_at) VALUES(?1,?2,?3,'father',?4,?4)").bind(ulid(),f,phone,NOW).run();}
describe('audience eligibility and fake export (fictional)',()=>{
 beforeEach(resetAudience,60000);
 it('AUD-006 unknown, independent testimonial/referral, withdrawn, opt-out, merge-unconfirmed and erased excluded',async()=>{
  await seedFamilies(20,100);
  const unknown=await family('+447700900200',{},false);await setStage(unknown);
  await recordTestimonialConsent(testimonialCtx('admin'),unknown,payload);
  await recordReferralConsent(referralCtx('admin'),unknown,{expected_revision:0,referral_consent_state:'granted',referral_consent_method:'form'});
  const revoked=await family('+447700900201');await setStage(revoked);await withdraw(revoked);
  const opt=await family('+447700900202');await setStage(opt);await env.DB.prepare('UPDATE families SET contact_opt_out=1 WHERE id=?1').bind(opt).run();
  const a=await family('+447700900203'),b=await family('+447700900204');await setStage(a);await setStage(b);
  expect((await req('POST','/families/'+a+'/merge','admin',{source_family_id:b,expected_updated_at:await token(a),source_expected_updated_at:await token(b)})).status).toBe(200);
  const erased=await family('+447700900205');await setStage(erased);
  expect((await req('POST','/families/'+erased+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await token(erased)})).status).toBe(200);
  const id=await draft();expect(await preview(id)).toEqual({audience_suppressed:false,audience_member_count:20});
  const h=await readAudienceConsent(ctx('admin','families.read'),a);
  await grantAudienceConsent(ctx(),a,{...grantInput,previous_id:h.previous_id,previous_revision:h.previous_revision,lineage_count:h.lineage_count,evidence_ref:'fake_reconfirm'});
  expect(await preview(id)).toEqual({audience_suppressed:false,audience_member_count:21});
 },60000);
 it('AUD-007 +1 and mixed-number exclusion applies before every fixed filter, even explicit consent',async()=>{
  const safe=await family('+447700900210'),us=await family('+12125550170'),mixed=await family('+447700900211');await contact(mixed,'+12125550171');
  const fixtures=[safe,us,mixed];for(const f of fixtures)await setStage(f);
  const teacher=ulid();await env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake teacher','male',600,?2,?2)").bind(teacher,NOW).run();
  for(const f of fixtures){
   const child=ulid();await env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake child',?3,?3)").bind(child,f,NOW).run();
   await env.DB.prepare("INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at) VALUES(?1,?2,?3,?4,'2026-07-01T09:00:00.000Z',30,'attended',?5,?5)").bind(ulid(),child,f,teacher,NOW).run();
  }
  const check=async(key:string,value:string)=>{const id=await draft(key,value),c=mk(),s=await segmentRow(c,id),r=await readAudienceSupport(env.DB,{userId:'u_marketing',role:'marketing'},s,c.now,true);expect(r?.candidate_count).toBe(1);expect(JSON.parse(r!.member_snapshot!).map((x:string[])=>x[0])).toEqual([safe]);expect(await preview(id)).toEqual({audience_suppressed:true});};
  await check('stage_is','qualified');await check('source_is','whatsapp_ad');
  for(const days of ['30','60','90'])await check('trial_attended_not_subscribed',days);
  for(const f of fixtures){
   const c=(await env.DB.prepare('SELECT id FROM children WHERE family_id=?1').bind(f).first<{id:string}>())!;
   await env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-06-01','Africa/Cairo',?5,?5)").bind(ulid(),c.id,f,teacher,NOW).run();
  }
  await check('active_subscription','yes');
  await env.DB.prepare("UPDATE subscriptions SET status='paused',paused_at='2026-07-01T09:00:00.000Z',pause_return_date='2026-12-01'").run();
  for(const days of ['30','60','90'])await check('paused_since',days);
  await env.DB.prepare("UPDATE subscriptions SET status='stopped',end_date='2026-11-01',stop_reason_key='other'").run();await check('formerly_subscribed','yes');
 },60000);
 it('AUD-008 complementary suppression blocks one-filter differencing and rejects combinations',async()=>{
  await seedFamilies(20,100);await seedFamilies(1,200,{source_key:'website'});
  const broad=await draft(),narrow=await draft('source_is','whatsapp_ad'),hidden=await draft('source_is','website');
  for(const id of [broad,narrow,hidden])expect(await preview(id)).toEqual({audience_suppressed:true});
  await expect(createAudienceSegment(mk(),{filter_key:'stage_is',filter_value:'qualified',and:{filter_key:'source_is',filter_value:'whatsapp_ad'}})).rejects.toMatchObject({code:'validation'});
  await seedFamilies(19,201,{source_key:'website'});
  expect(await preview(broad)).toEqual({audience_suppressed:false,audience_member_count:40});
  expect(await preview(narrow)).toEqual({audience_suppressed:false,audience_member_count:20});
  expect(await preview(hidden)).toEqual({audience_suppressed:false,audience_member_count:20});
 },60000);
 it('AUD-009 threshold live, invalid setting fails closed, empty/suppressed no number or list',async()=>{
  await seedFamilies(20,100);const id=await draft();expect(await preview(id)).toEqual({audience_suppressed:false,audience_member_count:20});
  await setting(AUDIENCE_MIN_SETTING,21);expect(await preview(id)).toEqual({audience_suppressed:true});
  await setting(AUDIENCE_MIN_SETTING,19);await expect(preview(id)).rejects.toMatchObject({code:'conflict'});
  await setting(AUDIENCE_MIN_SETTING,'20');await expect(preview(id)).rejects.toMatchObject({code:'conflict'});
  await setting(AUDIENCE_MIN_SETTING,20);expect(await preview(await draft('stage_is','lost'))).toEqual({audience_suppressed:true});
 },60000);
 it('AUD-010 fake only, explicit owner/admin approval, retry, count-only audit, stale replay blocked',async()=>{
  await seedFamilies(20,100);const id=await draft(),d=new FakeAudienceAdapter(async()=>{},1);
  await expect(simulateAudienceExport({DB:env.DB,APP_ENV:'production'},admin(),id,{approved:true,expected_revision:1,expected_count:20},d)).rejects.toMatchObject({code:'forbidden'});
  await expect(simulateAudienceExport(local(),mk(),id,{approved:true,expected_revision:1,expected_count:20},d)).rejects.toMatchObject({code:'forbidden'});
  await expect(simulateAudienceExport(local(),admin(),id,{approved:false,expected_revision:1,expected_count:20},d)).rejects.toMatchObject({code:'validation'});
  expect(await use(id,d)).toEqual({status:'retryable',delivery:'fake'});
  expect(await use(id,d)).toEqual({status:'accepted',delivery:'fake',audience_member_count:20,audience_revision:2});
  await expect(use(id,d)).rejects.toMatchObject({code:'conflict'});expect(d.acceptedCount).toBe(1);
  const log=await rows<{after_json:string}>("SELECT after_json FROM audit_log WHERE entity='segments' AND action='fake_export'");expect(log.map(x=>JSON.parse(x.after_json))).toEqual([{count:20}]);
  const own=await createAudienceSegment(ctx('sales','broadcasts.draft'),{filter_key:'stage_is',filter_value:'qualified'});
  await expect(preview(own.id)).rejects.toMatchObject({code:'not_found'});
  await expect(previewAudience(ctx('sales','broadcasts.draft'),id)).rejects.toMatchObject({code:'forbidden'});
 },60000);
 it('AUD-011 withdrawal, opt-out and equal-count member swap during preflight prevent fake acceptance',async()=>{
  const fs=await seedFamilies(20,100),id=await draft();
  const revoked=new FakeAudienceAdapter(async()=>{await withdraw(fs[0]!);});
  await expect(use(id,revoked)).rejects.toMatchObject({code:'conflict'});expect(revoked.acceptedCount).toBe(0);
  await seedFamilies(1,300);
  const swap=new FakeAudienceAdapter(async()=>{await env.DB.prepare('UPDATE families SET contact_opt_out=1 WHERE id=?1').bind(fs[1]!).run();await seedFamilies(1,301);});
  await expect(use(id,swap)).rejects.toMatchObject({code:'conflict'});expect(swap.acceptedCount).toBe(0);
  expect(await preview(id)).toEqual({audience_suppressed:false,audience_member_count:20});
  expect(await rows("SELECT id FROM audit_log WHERE entity='segments' AND action='fake_export'")).toEqual([]);
 },60000);
 it('AUD-012 commit-time guard blocks withdrawal after final recheck, concurrent approvals one winner',async()=>{
  const fs=await seedFamilies(20,100),id=await draft(),d=new FakeAudienceAdapter(),c=admin(),commit=c.tx.commit.bind(c.tx);
  c.tx.commit=async()=>{await withdraw(fs[0]!);return commit();};
  await expect(simulateAudienceExport(local(),c,id,{approved:true,expected_revision:1,expected_count:20},d)).rejects.toMatchObject({code:'conflict'});expect(d.acceptedCount).toBe(0);
  await seedFamilies(1,300);const a=new FakeAudienceAdapter(),b=new FakeAudienceAdapter(),r=await Promise.allSettled([use(id,a),use(id,b)]);
  expect(r.map(x=>x.status).sort()).toEqual(['fulfilled','rejected']);expect(a.acceptedCount+b.acceptedCount).toBe(1);
 },60000);
 it('AUD-013 registry collision checks and no raw support/identifiers in released payload',async()=>{
  const names=['audience_consent_state','audience_consent_method','audience_consent_evidence_ref','audience_purpose_key','audience_segment_key','audience_filter_key','audience_filter_value','audience_revision','audience_recorded_at','audience_recorded_by','audience_withdrawn_at','audience_withdrawn_by','audience_member_count','audience_suppressed'];
  const personal=new Set(names.slice(0,3));for(const name of names){
   expect(PERSONAL_FIELDS.includes(name)).toBe(personal.has(name));
   for(const [t,r] of Object.entries(PRIVACY_REGISTRY)){if(t==='audience_contact_preferences'||t==='segments')continue;expect(r.other).not.toContain(name);expect(Object.keys(r.personal)).not.toContain(name);}
  }
  const ids=await seedFamilies(20,100),r=await preview(await draft());expect(Object.keys(r).sort()).toEqual(['audience_member_count','audience_suppressed']);
  for(const f of ids)expect(JSON.stringify(r)).not.toContain(f);
 },60000);
});

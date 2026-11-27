import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/families/module';
import { FakeReferralBillingAdapter,billingStatus,simulateReferralProgressEvent,planReferralTask } from '../src/modules/families/referral-ask-planner';
import { FakeReferralDeliveryAdapter,simulateReferralAsk } from '../src/modules/families/referral-ask-delivery';
import { recordReferralConsent,recordReferralOutcome,readReferralAsk } from '../src/modules/families/referral-ask-service';
import { REFERRAL_SETTINGS } from '../src/modules/families/referral-ask-settings';
import { reviseProgressDraft } from '../src/modules/subscriptions/progress-reports';
import { progressCtx,sampleContent } from './support/progress-reports-harness';
import { req } from './support/families-harness';
import { resetReferralFixtures,referralCtx,reportFixture,rows,snapshot,token,setting,NOW } from './support/referral-asks-harness';
import { ulid } from '../src/shared/ulid';

const local=()=>({DB:env.DB,APP_ENV:'local' as const}),billing=()=>new FakeReferralBillingAdapter();
const clock=(days=0)=>new Date(Date.parse(NOW)+days*86400000);
const tx=(now:Date)=>new TxImpl({db:env.DB,module:def,actor:'handler:families.referralPilot',now:()=>now});
const fire=(f:{familyId:string;reportId:string},b:FakeReferralBillingAdapter,now=clock())=>simulateReferralProgressEvent(local(),tx(now),now,{familyId:f.familyId,reportId:f.reportId},b);
async function suggested(f:{familyId:string;reportId:string},b:FakeReferralBillingAdapter,now=clock()){
  b.set(f.familyId,'clear');const r=await fire(f,b,now);if(r.status!=='suggested')throw Error('expected referral suggestion');return r.askId;
}
const grant=(f:string,rev=0,state='granted')=>recordReferralConsent(referralCtx(),f,{expected_revision:rev,referral_consent_state:state,referral_consent_method:'call'});
const ask=(key:string,rev:number,b:FakeReferralBillingAdapter,d:FakeReferralDeliveryAdapter,now=clock())=>simulateReferralAsk(local(),referralCtx('sales',true,'u_sales',now.toISOString()),key,{expected_revision:rev},b,d);
async function combine(a:{familyId:string},b:{familyId:string}){
  const r=await req('POST','/families/'+a.familyId+'/merge','admin',{source_family_id:b.familyId,expected_updated_at:await token(a.familyId),source_expected_updated_at:await token(b.familyId)});expect(r.status).toBe(200);
}
describe('referral eligibility and local fake delivery',()=>{
  beforeEach(resetReferralFixtures);
  it('REF-006 reviewed AND sent current report required; threshold and surah settings',async()=>{
    const b=billing(),unsent=await reportFixture('+447700900100',{},false),low=await reportFixture('+447700900101',{rating:3}),surah=await reportFixture('+447700900102',{rating:2,surah_completed:true});
    for(const f of [unsent,low,surah])b.set(f.familyId,'clear');
    expect(await fire(unsent,b)).toEqual({status:'skipped'});expect(await fire(low,b)).toEqual({status:'skipped'});
    await setting(REFERRAL_SETTINGS.surahEnabled,false);expect(await fire(surah,b)).toEqual({status:'skipped'});
    await setting(REFERRAL_SETTINGS.surahEnabled,true);await setting(REFERRAL_SETTINGS.requireSent,false);expect(await fire(surah,b)).toEqual({status:'skipped'});
    await setting(REFERRAL_SETTINGS.requireSent,true);const s=await fire(surah,b);expect(s.status).toBe('suggested');
    expect(await rows('SELECT referral_trigger_key FROM referral_asks')).toEqual([{referral_trigger_key:'surah_completed'}]);
    await setting(REFERRAL_SETTINGS.minRating,3);expect((await fire(low,b)).status).toBe('suggested');
  });
  it('REF-007 billing unknown, overdue, adapter error, opt-out and any +1 contact fail closed',async()=>{
    const b=billing(),a=await reportFixture(),us=await reportFixture('+12125550101'),mix=await reportFixture('+447700900101');
    expect(await billingStatus({check:async()=>{throw Error('fake unavailable');}},a.familyId,clock(),7)).toBe('unknown');
    const before=await snapshot();expect(await fire(a,b)).toEqual({status:'skipped'});b.set(a.familyId,'overdue');expect(await fire(a,b)).toEqual({status:'skipped'});expect(await snapshot()).toEqual(before);
    b.set(a.familyId,'clear');await env.DB.prepare('UPDATE families SET contact_opt_out=1 WHERE id=?1').bind(a.familyId).run();expect(await fire(a,b)).toEqual({status:'skipped'});
    b.set(us.familyId,'clear');await grant(us.familyId);expect(await fire(us,b)).toEqual({status:'skipped'});
    const added=await req('POST','/families/'+mix.familyId+'/contacts','admin',{phone:'+12125550102',relation:'other'});expect(added.status).toBe(201);b.set(mix.familyId,'clear');expect(await fire(mix,b)).toEqual({status:'skipped'});
    expect(await rows('SELECT id FROM referral_asks')).toEqual([]);
    await expect(simulateReferralProgressEvent({DB:env.DB,APP_ENV:'production'},tx(clock()),clock(),{familyId:a.familyId,reportId:a.reportId},b)).rejects.toMatchObject({code:'forbidden'});
  });
  it('REF-008 duplicate events and concurrent create across children yield exactly one family suggestion',async()=>{
    const a=await reportFixture(),b=await reportFixture('+447700900101');await combine(a,b);const adapter=billing();adapter.set(a.familyId,'clear');
    const auditBefore=await rows<{id:string}>("SELECT id FROM audit_log WHERE entity='referral_asks' AND action='suggest' ORDER BY id");
    const second={familyId:a.familyId,reportId:b.reportId},r=await Promise.all([fire(a,adapter),fire(second,adapter)]);
    expect(r.filter(x=>x.status==='suggested')).toHaveLength(1);expect(r.filter(x=>x.status==='skipped')).toHaveLength(1);
    const saved=await rows<{id:string;referral_trigger_ref_id:string}>('SELECT id,referral_trigger_ref_id FROM referral_asks');expect(saved).toHaveLength(1);const before=await snapshot();
    const same={familyId:a.familyId,reportId:saved[0]!.referral_trigger_ref_id};
    expect(await fire(same,adapter)).toEqual({status:'existing',askId:saved[0]!.id});expect(await fire(same,adapter)).toEqual({status:'existing',askId:saved[0]!.id});
    expect(await snapshot()).toEqual(before);const auditAfter=await rows<{id:string;entity_id:string}>("SELECT id,entity_id FROM audit_log WHERE entity='referral_asks' AND action='suggest' ORDER BY id");
    expect(auditAfter.filter(x=>!auditBefore.some(old=>old.id===x.id))).toEqual([expect.objectContaining({entity_id:saved[0]!.id})]);
  });
  it('REF-009 unknown consent permits internal suggestion only; task intent dedupes and fake retry/receipt is exact',async()=>{
    const f=await reportFixture(),b=billing(),key=await suggested(f,b),d=new FakeReferralDeliveryAdapter(1);
    expect((await planReferralTask(env.DB,clock(),key,b)).create).toBeNull();await expect(ask(key,1,b,d)).rejects.toMatchObject({code:'conflict'});expect(d.attempts).toBe(0);
    await grant(f.familyId);const p=await planReferralTask(env.DB,clock(),key,b);expect(p.create).toMatchObject({typeKey:'referral_ask',scope:'family',assigneeId:'u_sales',contact:true});
    const task=p.create!;await env.DB.prepare("INSERT INTO tasks(id,scope,family_id,type_key,title,due_at,assignee_id,dedupe_key,created_at,updated_at) VALUES(?1,'family',?2,'referral_ask','Fake task',?3,?4,?5,?3,?3)").bind(ulid(),f.familyId,NOW,task.assigneeId,task.dedupeKey).run();
    expect((await planReferralTask(env.DB,clock(),key,b)).create).toBeNull();const before=await snapshot();
    expect(await ask(key,1,b,d)).toMatchObject({status:'retryable'});expect(await snapshot()).toEqual(before);
    const sent=await ask(key,1,b,d);expect(sent).toMatchObject({status:'asked',delivery:'fake'});const after=await snapshot(),attempts=d.attempts;
    expect(await ask(key,1,b,d)).toEqual(sent);expect(d.attempts).toBe(attempts);expect(d.acceptedCount).toBe(1);expect(await snapshot()).toEqual(after);
    expect((await planReferralTask(env.DB,clock(),key,b)).settle).toMatchObject({action:'complete',dedupeKey:task.dedupeKey});
    expect(await recordReferralOutcome(referralCtx(),key,{expected_revision:2,referral_outcome:'referred'})).toMatchObject({status:'closed',referral_outcome:'referred'});
  });
  it('REF-010 withdrawal between suggestion and ask, including commit race, prevents DB ask',async()=>{
    const f=await reportFixture(),b=billing(),key=await suggested(f,b),d=new FakeReferralDeliveryAdapter();await grant(f.familyId);
    const auditBefore=await rows("SELECT id FROM audit_log WHERE entity='referral_asks' AND action='fake_ask' ORDER BY id");
    const ctx=referralCtx(),commit=ctx.tx.commit.bind(ctx.tx);
    ctx.tx.commit=async()=>{await grant(f.familyId,1,'withdrawn');return commit();};
    await expect(simulateReferralAsk(local(),ctx,key,{expected_revision:1},b,d)).rejects.toMatchObject({code:'conflict'});
    expect(await readReferralAsk(referralCtx('sales',false),key)).toMatchObject({status:'cancelled',asked_at:null,referral_delivery_kind:null});
    const attempts=d.attempts;await expect(ask(key,2,b,d)).rejects.toMatchObject({code:'conflict'});expect(d.attempts).toBe(attempts);
    expect(await rows("SELECT id FROM audit_log WHERE entity='referral_asks' AND action='fake_ask' ORDER BY id")).toEqual(auditBefore);
  });
  it('REF-011 report correction, fresh overdue and opt-out block a formerly eligible suggestion',async()=>{
    const f=await reportFixture(),b=billing(),key=await suggested(f,b),d=new FakeReferralDeliveryAdapter();await grant(f.familyId);
    b.set(f.familyId,'overdue');await expect(ask(key,1,b,d)).rejects.toMatchObject({code:'conflict'});b.set(f.familyId,'clear');
    await env.DB.prepare('UPDATE families SET contact_opt_out=1 WHERE id=?1').bind(f.familyId).run();await expect(ask(key,1,b,d)).rejects.toMatchObject({code:'conflict'});await env.DB.prepare('UPDATE families SET contact_opt_out=0 WHERE id=?1').bind(f.familyId).run();
    await reviseProgressDraft(progressCtx('progressReports.write','admin'),f.reportId,{expected_revision:4,content:{...sampleContent,rating:5},correction_reason_key:'accuracy'});
    await expect(ask(key,1,b,d)).rejects.toMatchObject({code:'conflict'});expect(d.attempts).toBe(0);
  });
  it('REF-012 cooldown includes all children and exact elapsed boundary, never creates twice from one report',async()=>{
    const a=await reportFixture(),b=await reportFixture('+447700900101');await combine(a,b);const adapter=billing(),key=await suggested(a,adapter);await grant(a.familyId);
    await ask(key,1,adapter,new FakeReferralDeliveryAdapter());await recordReferralOutcome(referralCtx(),key,{expected_revision:2,referral_outcome:'declined'});
    const second={familyId:a.familyId,reportId:b.reportId};expect(await fire(second,adapter,clock(89))).toEqual({status:'skipped'});
    expect((await fire(second,adapter,clock(90))).status).toBe('suggested');expect((await fire(a,adapter,clock(180))).status).toBe('existing');
    expect(await rows('SELECT id FROM referral_asks')).toHaveLength(2);
  });
});

import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { createProgressDraft,reviseProgressDraft,submitProgressReport,reviewProgressReport,readProgressReport,listProgressVersions } from '../src/modules/subscriptions/progress-reports';
import { FakeProgressAdapter,previewProgressReport,simulateProgressDelivery,readProgressAttendance } from '../src/modules/subscriptions/progress-report-delivery';
import { planMonthlyProgressBatch } from '../src/modules/subscriptions/progress-report-planner';
import { PROGRESS_SETTINGS } from '../src/modules/subscriptions/progress-report-settings';
import { fixture,resetProgressFixtures,progressCtx,progressRows,progressSnapshot,REPORT_MONTH,REPORT_NOW,sampleContent,setProgressSetting } from './support/progress-reports-harness';
import { createCard,req } from './support/families-harness';
import { ulid } from '../src/shared/ulid';

const write=()=>progressCtx('progressReports.write'),review=()=>progressCtx('progressReports.review','coordinator'),adminWrite=()=>progressCtx('progressReports.write','admin'),read=()=>progressCtx('progressReports.read');
const send=(id:string,rev:number,version:number,adapter:FakeProgressAdapter)=>simulateProgressDelivery(env,review(),id,{expected_revision:rev,expected_version:version},adapter);
async function ready(subscriptionId:string,content=sampleContent){
  const d=await createProgressDraft(write(),{subscription_id:subscriptionId,month:REPORT_MONTH,content});
  await submitProgressReport(write(),d.id,{expected_revision:1});return reviewProgressReport(review(),d.id,{expected_revision:2});
}
async function familyToken(id:string):Promise<string>{return (await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(id).first<{updated_at:string}>())!.updated_at;}
describe('local fake progress delivery and family privacy',()=>{
  beforeEach(resetProgressFixtures);
  it('PRG-011 reviewed version only; parent text allowlist, retry and exact replay without duplicate event',async()=>{
    const f=await fixture(),other=await fixture('+12125550171','u_teacher2'),privateText='Fictional sibling other child, price 999 USD and payment 123';
    const d=await createProgressDraft(write(),{subscription_id:f.subscriptionId,month:REPORT_MONTH,content:{...sampleContent,teacher_notes:privateText}}),adapter=new FakeProgressAdapter(1);
    await expect(send(d.id,1,1,adapter)).rejects.toMatchObject({code:'conflict'});expect(adapter.attempts).toBe(0);
    await submitProgressReport(write(),d.id,{expected_revision:1});await expect(send(d.id,2,1,adapter)).rejects.toMatchObject({code:'conflict'});
    await reviewProgressReport(review(),d.id,{expected_revision:2});
    await setProgressSetting(PROGRESS_SETTINGS.format,'text');const preview=await previewProgressReport(review(),d.id);
    expect(preview.format).toBe('text');expect(preview.body).toContain('التقييم: 4/5');expect(preview.body).toContain('سورة رقم 2');
    for(const secret of [privateText,'999','USD','payment',f.childId,other.childId,other.familyId,'Fake child'])expect(preview.body).not.toContain(secret);
    const before=await progressSnapshot();expect(await send(d.id,3,1,adapter)).toMatchObject({status:'retryable',delivery:'fake'});expect(await progressSnapshot()).toEqual(before);
    const sent=await send(d.id,3,1,adapter);expect(sent).toMatchObject({status:'sent',version:1,delivery:'fake'});expect(adapter.acceptedCount).toBe(1);
    const settled=await progressSnapshot(),attempts=adapter.attempts;expect(await send(d.id,3,1,adapter)).toEqual(sent);expect(adapter.attempts).toBe(attempts);expect(await progressSnapshot()).toEqual(settled);
    expect(await progressRows("SELECT payload_json FROM events WHERE name='progressReport.sent'")).toEqual([{payload_json:JSON.stringify({reportId:d.id,familyId:f.familyId})}]);
    expect(JSON.stringify(await progressRows("SELECT after_json FROM audit_log WHERE entity LIKE 'progress_report%'"))).not.toContain(privateText);
  });
  it('PRG-012 local-only, opt-out guard and commit race; teacher cannot send',async()=>{
    const f=await fixture(),r=await ready(f.subscriptionId),adapter=new FakeProgressAdapter();
    await expect(simulateProgressDelivery({DB:env.DB,APP_ENV:'production'},review(),r.id,{expected_revision:3,expected_version:1},adapter)).rejects.toMatchObject({code:'forbidden'});
    await expect(simulateProgressDelivery(env,write(),r.id,{expected_revision:3,expected_version:1},adapter)).rejects.toMatchObject({code:'forbidden'});
    await env.DB.prepare("UPDATE families SET contact_opt_out=1 WHERE id=?1").bind(f.familyId).run();
    await expect(send(r.id,3,1,adapter)).rejects.toMatchObject({code:'conflict'});expect(adapter.attempts).toBe(0);
    await env.DB.prepare("UPDATE families SET contact_opt_out=0 WHERE id=?1").bind(f.familyId).run();
    const ctx=review(),commit=ctx.tx.commit.bind(ctx.tx),before=await progressSnapshot();
    ctx.tx.commit=async()=>{await env.DB.prepare("UPDATE families SET contact_opt_out=1 WHERE id=?1").bind(f.familyId).run();return commit();};
    await expect(simulateProgressDelivery(env,ctx,r.id,{expected_revision:3,expected_version:1},adapter)).rejects.toMatchObject({code:'conflict'});expect(await progressSnapshot()).toEqual(before);
    expect((await readProgressReport(read(),r.id)).status).toBe('reviewed');expect(adapter.acceptedCount).toBe(1); // in-memory fake acceptance is NOT a real delivery/atomic external guarantee.
  });
  it('PRG-013 approved correction appends version; never overwrites sent content; new review required',async()=>{
    const f=await fixture(),r=await ready(f.subscriptionId),adapter=new FakeProgressAdapter();
    await send(r.id,3,1,adapter);
    await expect(reviseProgressDraft(write(),r.id,{expected_revision:4,content:sampleContent,correction_reason_key:'accuracy'})).rejects.toMatchObject({code:'forbidden'});
    await setProgressSetting(PROGRESS_SETTINGS.corrections,'disabled');await expect(reviseProgressDraft(adminWrite(),r.id,{expected_revision:4,content:sampleContent,correction_reason_key:'accuracy'})).rejects.toMatchObject({code:'conflict'});
    await setProgressSetting(PROGRESS_SETTINGS.corrections,'enabled');
    const c=await reviseProgressDraft(adminWrite(),r.id,{expected_revision:4,content:{...sampleContent,rating:5},correction_reason_key:'accuracy'});
    expect(c).toMatchObject({current_version:2,revision:5,status:'draft',sent_to_parent_at:null,correction_reason_key:'accuracy'});
    expect((await listProgressVersions(read(),r.id,{})).versions.map(x=>x.rating)).toEqual([4,5]);
    await expect(send(r.id,3,1,adapter)).rejects.toMatchObject({code:'conflict'});await expect(send(r.id,5,2,adapter)).rejects.toMatchObject({code:'conflict'});
    const plan=await planMonthlyProgressBatch(env.DB,new Date(REPORT_NOW),{month:REPORT_MONTH});expect(plan.create).toContainEqual(expect.objectContaining({typeKey:'progress_report_fill',dedupeKey:'progress_report_fill:'+f.subscriptionId+':'+REPORT_MONTH+':2'}));
    await submitProgressReport(write(),r.id,{expected_revision:5});await reviewProgressReport(review(),r.id,{expected_revision:6});await send(r.id,7,2,adapter);
    expect(adapter.acceptedCount).toBe(2);expect(await progressRows("SELECT action FROM audit_log WHERE entity_id=?1 AND entity='progress_reports' AND action='fake_send'",r.id)).toHaveLength(2);
  });
  it('PRG-014 attendance reads only this subscription and month, never notes or prices',async()=>{
    const f=await fixture(),other=await fixture('+12125550171','u_teacher2'),r=await ready(f.subscriptionId);
    for(const [sub,fam,teacher,at,status] of [[f.subscriptionId,f.familyId,f.teacherId,'2026-06-01T10:00:00.000Z','held'],[f.subscriptionId,f.familyId,f.teacherId,'2026-06-02T10:00:00.000Z','student_absent'],[f.subscriptionId,f.familyId,f.teacherId,'2026-07-02T10:00:00.000Z','held'],[other.subscriptionId,other.familyId,other.teacherId,'2026-06-01T10:00:00.000Z','held']]){
      await env.DB.prepare("INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,status,note,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?6,'Fake private lesson note',?7,?7)").bind(ulid(),sub,fam,teacher,at,status,REPORT_NOW).run();
    }
    expect(await readProgressAttendance(read(),r.id)).toEqual({month:REPORT_MONTH,held:1,student_absent:1,teacher_absent:0,held_minutes:30});
  });
  it('PRG-015 real family merge and erase events move all versions then irreversibly clear private fields',async()=>{
    const f=await fixture(),target=await createCard('+12125550172'),d=await createProgressDraft(write(),{subscription_id:f.subscriptionId,month:REPORT_MONTH,content:sampleContent});
    await reviseProgressDraft(write(),d.id,{expected_revision:1,content:{...sampleContent,rating:5,teacher_notes:'Fictional second private note'}});
    const merged=await req('POST','/families/'+target.family.id+'/merge','admin',{source_family_id:f.familyId,expected_updated_at:await familyToken(target.family.id),source_expected_updated_at:await familyToken(f.familyId)});
    expect(merged.status).toBe(200);expect(await progressRows('SELECT family_id,revision FROM progress_reports WHERE id=?1',d.id)).toEqual([{family_id:target.family.id,revision:3}]);
    expect(await progressRows('SELECT family_id,rating FROM progress_report_versions WHERE report_id=?1 ORDER BY version',d.id)).toEqual([{family_id:target.family.id,rating:4},{family_id:target.family.id,rating:5}]);
    expect((await readProgressReport(read(),d.id)).content.teacher_notes).toBe('Fictional second private note');
    const erased=await req('POST','/families/'+target.family.id+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await familyToken(target.family.id)});
    expect(erased.status).toBe(200);
    const privateFields={memorized_from:null,memorized_to:null,report_level_key:null,rating:null,surah_completed:null,teacher_notes:null};
    expect(await progressRows('SELECT memorized_from,memorized_to,report_level_key,rating,surah_completed,teacher_notes FROM progress_report_versions WHERE report_id=?1 ORDER BY version',d.id)).toEqual([privateFields,privateFields]);
    await expect(readProgressReport(read(),d.id)).rejects.toMatchObject({code:'not_found'});
    await expect(env.DB.prepare("UPDATE progress_report_versions SET teacher_notes='Fake restored' WHERE report_id=?1").bind(d.id).run()).rejects.toThrow(/append-only|family_anonymized/);
    expect(await progressRows('SELECT id,current_version FROM progress_reports WHERE id=?1',d.id)).toEqual([{id:d.id,current_version:2}]);
    expect(JSON.stringify(await progressRows("SELECT before_json,after_json FROM audit_log WHERE entity LIKE 'progress_report%'"))).not.toMatch(/Fictional private note|Fictional second private note/);
  });
});

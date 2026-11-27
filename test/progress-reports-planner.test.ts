import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { planMonthlyProgressBatch,type ProgressPlan,type ProgressTaskIntent } from '../src/modules/subscriptions/progress-report-planner';
import { PROGRESS_SETTINGS } from '../src/modules/subscriptions/progress-report-settings';
import { createProgressDraft,submitProgressReport,reviewProgressReport } from '../src/modules/subscriptions/progress-reports';
import { FakeProgressAdapter,simulateProgressDelivery } from '../src/modules/subscriptions/progress-report-delivery';
import { CAIRO_TZ,zonedToUtc } from '../src/shared/time';
import { ulid } from '../src/shared/ulid';
import { fixture,resetProgressFixtures,progressCtx,progressRows,progressSnapshot,REPORT_MONTH,sampleContent,setProgressSetting } from './support/progress-reports-harness';

const plan=(day:string,after:string|null=null,limit=25)=>planMonthlyProgressBatch(env.DB,zonedToUtc(day,'00:00',CAIRO_TZ),{month:REPORT_MONTH,after,limit});
async function seedTask(t:ProgressTaskIntent){
  await env.DB.prepare("INSERT INTO tasks(id,scope,family_id,subscription_id,teacher_id,type_key,title,due_at,assignee_id,dedupe_key,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,'Fake task',?7,?8,?9,?10,?10)").bind(ulid(),t.scope,t.familyId,t.subscriptionId,t.teacherId,t.typeKey,t.dueAt,t.assigneeId??'role:coordinator',t.dedupeKey,'2026-06-24T00:00:00.000Z').run();
}
const draft=(subscriptionId:string)=>createProgressDraft(progressCtx('progressReports.write'),{subscription_id:subscriptionId,month:REPORT_MONTH,content:sampleContent});
const review=()=>progressCtx('progressReports.review','coordinator');
describe('monthly progress planning (read-only intents, no cron wiring)',()=>{
  beforeEach(resetProgressFixtures);
  it('PRG-008 monthly opening boundary, assigned teacher, paused/stopped excluded, stable dedupe and read-only replay',async()=>{
    const a=await fixture(),b=await fixture('+12125550171'),c=await fixture('+12125550172','u_teacher2');
    await env.DB.prepare("UPDATE subscriptions SET status='paused',pause_return_date='2026-07-10' WHERE id=?1").bind(b.subscriptionId).run();
    await env.DB.prepare("UPDATE subscriptions SET status='stopped',stop_reason_key='other',end_date='2026-06-25' WHERE id=?1").bind(c.subscriptionId).run();
    const before=await progressSnapshot();expect((await plan('2026-06-23')).create).toEqual([]);
    const p=await plan('2026-06-24');expect(p.create).toEqual([expect.objectContaining({typeKey:'progress_report_fill',scope:'teacher',assigneeId:'u_teacher',subscriptionId:a.subscriptionId,contact:false})]);
    expect(p.fill_due_at).toBe(zonedToUtc('2026-07-01','00:00',CAIRO_TZ).toISOString());expect(await plan('2026-06-24')).toEqual(p);expect(await progressSnapshot()).toEqual(before);
    await seedTask(p.create[0]!);expect((await plan('2026-06-25')).create).toEqual([]);
    await env.DB.prepare("UPDATE subscriptions SET status='paused',pause_return_date='2026-07-10' WHERE id=?1").bind(a.subscriptionId).run();
    const paused=await plan('2026-06-25');expect(paused.create).toEqual([]);expect(paused.settle).toEqual([expect.objectContaining({dedupeKey:p.create[0]!.dedupeKey,action:'cancel',reason:'ineligible'})]);
  });
  it('PRG-009 review/send intent, exact escalation deadline, opt-out and completion',async()=>{
    const f=await fixture(),fill=(await plan('2026-06-24')).create[0]!;await seedTask(fill);
    const d=await draft(f.subscriptionId);await submitProgressReport(progressCtx('progressReports.write'),d.id,{expected_revision:1});
    const submitted=await plan('2026-06-26');expect(submitted.settle).toEqual([expect.objectContaining({dedupeKey:fill.dedupeKey,action:'complete'})]);
    expect(submitted.create).toEqual([expect.objectContaining({typeKey:'progress_report_send',scope:'family',contact:true,assigneeId:'u_sales',reportVersion:1,reportRevision:2})]);
    await seedTask(submitted.create[0]!);
    expect((await plan('2026-07-05')).create).toEqual([]);
    const overdue=await plan('2026-07-06');expect(overdue.create).toEqual([expect.objectContaining({typeKey:'escalation',scope:'family',contact:false})]);await seedTask(overdue.create[0]!);
    expect((await plan('2026-07-07')).create).toEqual([]);
    await env.DB.prepare("UPDATE families SET contact_opt_out=1 WHERE id=?1").bind(f.familyId).run();
    const opted=await plan('2026-07-07');expect(opted.create).toEqual([]);expect(opted.settle.filter(x=>x.reason==='opt_out').map(x=>x.dedupeKey).sort()).toEqual([submitted.create[0]!.dedupeKey,overdue.create[0]!.dedupeKey].sort());
    await env.DB.prepare("UPDATE families SET contact_opt_out=0 WHERE id=?1").bind(f.familyId).run();
    await reviewProgressReport(review(),d.id,{expected_revision:2});await simulateProgressDelivery(env,review(),d.id,{expected_revision:3,expected_version:1},new FakeProgressAdapter());
    const done=await plan('2026-07-07');expect(done.create).toEqual([]);expect(done.settle.filter(x=>x.reason==='sent')).toHaveLength(2);
  });
  it('PRG-010 editable settings and bounded cursor, no cross-family duplicate intents',async()=>{
    await fixture();await fixture('+12125550171');await fixture('+12125550172','u_teacher2');
    await setProgressSetting(PROGRESS_SETTINGS.fillDays,3);await setProgressSetting(PROGRESS_SETTINGS.sendDays,2);
    expect((await plan('2026-06-27')).create).toEqual([]);
    const seen:string[]=[],keys:string[]=[];let cursor:string|null=null;
    for(let i=0;i<4;i++){
      const page:ProgressPlan=await plan('2026-06-28',cursor,1);
      expect(page.scanned).toBeLessThanOrEqual(1);expect(page.send_due_at).toBe(zonedToUtc('2026-07-03','00:00',CAIRO_TZ).toISOString());
      for(const t of page.create){seen.push(t.subscriptionId);keys.push(t.dedupeKey);}
      const next:string|null=page.next_cursor;if(next===null){cursor=null;break;}expect(cursor===null||next>cursor).toBe(true);cursor=next;
    }
    expect(cursor).toBeNull();expect(seen).toHaveLength(3);expect(new Set(seen).size).toBe(3);expect(new Set(keys).size).toBe(3);
    await expect(plan('2026-06-28',null,26)).rejects.toMatchObject({code:'validation'});
    await setProgressSetting(PROGRESS_SETTINGS.fillDays,29);await expect(plan('2026-06-28')).rejects.toMatchObject({code:'conflict'});
  });
});

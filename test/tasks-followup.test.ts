// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// T11-03 / O16: delegated, revocable pilot proposal. Fictional fixtures only.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { EventEnvelope } from '../src/contracts/events';
import type { StageKey } from '../src/contracts/types';
import { addDays, CAIRO_TZ, zonedToUtc } from '../src/shared/time';
import { ulid } from '../src/shared/ulid';
import { runDaily } from '../src/worker/cron';
import { runJobs } from '../src/worker/jobs';
import { dispatchEvent } from '../src/worker/outbox';
import { buildRuntime } from '../src/worker/registry';
import { TxImpl } from '../src/worker/tx';
import { module as tasks } from '../src/modules/tasks/module';
// ٨ ديسمبر ٢٠٢٦: وحدة tasks بقت بتعلن append على `system_notifications` اللي مالكها `core`،
// فبناء الـruntime بـ[tasks] لوحده كان بيرمي RegistrationError («shared table not owned by any module»)
// والملف كله ماكانش بيحمّل. الإنتاج بيسجّل كل الوحدات، فالتست لازم يسجّل مالك الجدول كمان.
import { module as core } from '../src/modules/core/module';
import { createTask } from '../src/modules/tasks/service';
import { onTrialReopened } from '../src/modules/tasks/handlers';
import { followupDaily, FOLLOWUP_JOB, FOLLOWUP_BATCH, FOLLOWUP_DAYS } from '../src/modules/tasks/followup-cadence';
import { computeStage } from '../src/modules/pipeline/queries';
import { createCard, resetFamilies } from './support/families-harness';
import { count } from './support/harness';

const rt=buildRuntime([core, tasks]),today='2026-11-28',now=new Date('2026-11-28T03:00:00.000Z'),at=now.toISOString();
let seq=0;
const clock=(date:string)=>zonedToUtc(date,'12:00',CAIRO_TZ).toISOString();
async function family(age:number,createdAt=clock(addDays(today,-age))){
  const id=(await createCard('+121255501'+String(++seq).padStart(2,'0'))).family.id;
  await env.DB.prepare('UPDATE families SET created_at=?2 WHERE id=?1').bind(id,createdAt).run();return id;
}
async function stage(id:string,to:StageKey){
  const cur=await computeStage(env.DB,id),reason=to==='lost'?'price':to==='disqualified'?'not_a_customer':null;
  await env.DB.prepare('INSERT INTO stage_history(id,family_id,from_stage_key,to_stage_key,reason_key,at,actor,prev_id,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?6,?6)').bind(ulid(),id,cur.stage_key,to,reason,at,'handler:fake.stage',cur.last_history_id).run();
  // Deliberately leave families.stage_key stale.
}
const tx=()=>new TxImpl({db:env.DB,module:tasks.def,actor:'cron:daily',now:()=>now,runtimeCommitOnly:true});
const rows=async()=>(await env.DB.prepare("SELECT family_id,dedupe_key,status,due_at,assignee_id,title FROM tasks WHERE type_key='followup' ORDER BY dedupe_key").all<{family_id:string;dedupe_key:string;status:string;due_at:string;assignee_id:string;title:string}>()).results;
async function daily(date=now){expect((await runDaily(env,rt,date)).failed).toEqual([]);}
async function drain(){for(let i=0;i<30;i++){if(!await count("SELECT COUNT(*) AS n FROM jobs WHERE type=?1 AND status IN ('queued','running')",FOLLOWUP_JOB))return;const r=await runJobs(env,rt,new Date(now.getTime()+i*300_000),1);expect(r.error+r.failed).toBe(0);}throw new Error('follow-up jobs did not drain');}
async function manual(id:string,key:string,typeKey:'followup'|'next_step'='followup'){
  const t=tx();expect(await createTask(env.DB,t,{scope:'family',familyId:id,typeKey,assigneeId:'u_sales',dueAt:at,dedupeKey:key,contact:typeKey==='followup'},now)).toBe(true);await t.commitByRuntime();
}
async function payment(id:string){
  const p=ulid(),hash=String(++seq).padStart(64,'0');
  await env.DB.prepare("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at) VALUES(?1,?2,'payment',100,'USD',?3,?4,?4,?3,?3)").bind(p,id,at,hash).run();return p;
}
async function deliverPayment(familyId:string,paymentId:string){
  const e:EventEnvelope<'payment.recorded'>={id:ulid(),name:'payment.recorded',payload:{familyId,paymentId,amountMinor:100,currency:'USD'},emittedBy:'billing',at,attempts:0};
  await env.DB.prepare("INSERT INTO events(id,name,payload_json,emitted_by,at,status,attempts,updated_at) VALUES(?1,?2,?3,?4,?5,'pending',0,?5)").bind(e.id,e.name,JSON.stringify(e.payload),e.emittedBy,e.at).run();
  expect(await dispatchEvent(env,rt,e.id,now)).toBe('done');expect(await dispatchEvent(env,rt,e.id,now)).toBe('skipped');return e;
}
beforeEach(async()=>{seq=0;await env.DB.batch(['payment_allocations','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();await env.DB.prepare("DELETE FROM settings WHERE key IN ('tasks.fallback_coordinator_id','labels.task_types.followup')").run();});

describe('T11-03 proposed daily follow-up cadence',()=>{
  it('matches manual calendar computation; the latest reached milestone, unpaid subscription, UTC due, no duplicates or extra create audits',async()=>{
    const expected:string[]=[],milestone=(age:number)=>[...FOLLOWUP_DAYS].filter(d=>d<=age).at(-1);
    for(const d of [0,1,2,3,7,14,29,30,31]){const f=await family(d);if(d===3)await stage(f,'subscribed_unpaid');const m=milestone(d);if(m)expected.push(`followup_d${m}:${f}`);}
    await daily();await drain();const first=await rows();expect(first.map(r=>r.dedupe_key).sort()).toEqual(expected.sort());
    expect(first.every(r=>r.due_at==='2026-11-27T22:00:00.000Z'&&r.assignee_id==='u_sales'&&r.status==='open'&&/^متابعة \(اليوم (1|3|7|14|30)\)$/.test(r.title))).toBe(true);
    const audit=await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND action='create'");await daily();await drain();expect(await rows()).toEqual(first);expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND action='create'")).toBe(audit);
  });
  it('excludes opt-out, lost, disqualified, paid, active, erased, deleted and recorded-but-not-dispatched payments',async()=>{
    const opt=await family(1);await env.DB.prepare('UPDATE families SET contact_opt_out=1 WHERE id=?1').bind(opt).run();
    for(const s of ['lost','disqualified','paid','active'] as const)await stage(await family(1),s);
    const erased=await family(1),deleted=await family(1);await env.DB.prepare("UPDATE families SET anonymized_at=?2,parent_name=NULL,email=NULL,portal_auth_version=portal_auth_version+1,state_city=NULL,notes=NULL,next_step='[REDACTED]',priority_suggested_reason=NULL WHERE id=?1").bind(erased,at).run();await env.DB.prepare('UPDATE families SET deleted_at=?2 WHERE id=?1').bind(deleted,at).run();
    await payment(await family(1));const historical=await family(1);await stage(historical,'paid');await stage(historical,'lost');await stage(historical,'trial_booked');
    await daily();await drain();expect(await rows()).toEqual([]);
  });
  it('preserves terminal dedupe and skips another open follow-up; fallback assignment stays shared',async()=>{
    const a=await family(3),b=await family(3),c=await family(3);await manual(a,'manual:fake');await manual(b,`followup_d3:${b}`);
    await env.DB.prepare("UPDATE tasks SET status='done' WHERE dedupe_key=?1").bind(`followup_d3:${b}`).run();await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_sales'").run();
    await daily();await drain();expect((await rows()).map(r=>[r.dedupe_key,r.status,r.assignee_id])).toEqual(expect.arrayContaining([[`manual:fake`,'open','u_sales'],[`followup_d3:${b}`,'done','u_sales'],[`followup_d3:${c}`,'open','role:coordinator']]));expect(await rows()).toHaveLength(3);
  });
  it('uses Cairo calendar days across the spring gap and autumn repeated hour',async()=>{
    const a=await family(0,'2026-04-23T12:00:00.000Z');await daily(new Date('2026-04-24T03:00:00.000Z'));
    const b=await family(0,'2026-10-29T12:00:00.000Z');await daily(new Date('2026-10-30T03:00:00.000Z'));
    expect(await rows()).toEqual(expect.arrayContaining([expect.objectContaining({family_id:a,dedupe_key:`followup_d1:${a}`,due_at:'2026-04-23T22:00:00.000Z'}),expect.objectContaining({family_id:b,dedupe_key:`followup_d1:${b}`,due_at:'2026-10-29T22:00:00.000Z'})]));
  });
  it('assigns the milestone by Cairo midnight, not the UTC creation date',async()=>{
    // نفس اللحظة الحدودية: ٢١:٥٩:٥٩.٩٩٩Z لسه يوم ٢٥ في القاهرة (عمر ٣ أيام ← اليوم ٣)، و٢٢:٠٠:٠٠Z بقى يوم ٢٦ (عمر يومين ← اليوم ١).
    const a=await family(0,'2026-11-25T21:59:59.999Z'),b=await family(0,'2026-11-25T22:00:00.000Z');await daily();await drain();
    expect((await rows()).map(r=>r.dedupe_key).sort()).toEqual([`followup_d1:${b}`,`followup_d3:${a}`].sort());
  });
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك): إغلاق متأخر ميقفلش الدورة — الأسرة بترجع عند أحدث معلم وصلت له.
  it('a late close rejoins the cadence at the latest milestone instead of stopping for good',async()=>{
    const f=await family(1);
    await daily();await drain();
    expect((await rows()).map(r=>r.dedupe_key)).toEqual([`followup_d1:${f}`]);
    // لسه مفتوحة يوم ٥ ديسمبر (الأسرة عمرها ٨ أيام): مفيش تكديس ومفيش قفز — NO_OPEN بيمنع.
    await daily(new Date('2026-12-05T03:00:00.000Z'));await drain();
    expect((await rows()).map(r=>r.dedupe_key)).toEqual([`followup_d1:${f}`]);
    await env.DB.prepare("UPDATE tasks SET status='done' WHERE dedupe_key=?1").bind(`followup_d1:${f}`).run();
    await daily(new Date('2026-12-06T03:00:00.000Z'));await drain();
    const after=await rows();
    expect(after.map(r=>r.dedupe_key).sort()).toEqual([`followup_d1:${f}`,`followup_d7:${f}`]);
    expect(after.find(r=>r.dedupe_key===`followup_d7:${f}`)?.title).toBe('متابعة (اليوم 7)');
  });
  it('drains overflow without truncation or duplicate jobs on same-day replay',async()=>{
    for(let i=0;i<FOLLOWUP_BATCH*2+1;i++)await family(7);await daily();await daily();expect(await count('SELECT COUNT(*) AS n FROM jobs WHERE type=?1',FOLLOWUP_JOB)).toBe(1);await drain();expect(await rows()).toHaveLength(FOLLOWUP_BATCH*2+1);await daily();await drain();expect(await rows()).toHaveLength(FOLLOWUP_BATCH*2+1);
  });
  it('rejects commit when payment or competing manual follow-up arrives after planning',async()=>{
    const f=await family(1),t=tx();await followupDaily({env,tx:t,now,today});await payment(f);await expect(t.commitByRuntime()).rejects.toThrow();expect(await rows()).toEqual([]);
    const g=await family(1),u=tx();await followupDaily({env,tx:u,now,today});await manual(g,'manual:race');await expect(u.commitByRuntime()).rejects.toThrow();expect((await rows()).map(r=>r.dedupe_key)).toEqual(['manual:race']);
  });
  it('cancels open followups only, including merged ancestors, without rewriting done tasks or other work',async()=>{
    const f=await family(1),source=await family(1);await manual(f,'manual:open');await manual(f,'manual:done');await manual(f,'manual:other','next_step');await manual(source,'manual:ancestor');
    await env.DB.prepare("UPDATE tasks SET status='done' WHERE dedupe_key='manual:done'").run();const p=await payment(f);
    await env.DB.prepare('UPDATE families SET merged_into_id=?2,deleted_at=?3 WHERE id=?1').bind(source,f,at).run();await deliverPayment(f,p);await daily();await drain();
    expect((await rows()).map(r=>[r.dedupe_key,r.status])).toEqual([['manual:ancestor','cancelled'],['manual:done','done'],['manual:open','cancelled']]);expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key='manual:other' AND status='open'")).toBe(1);
  });
  it('cancels target followups when a previously paid source merges, even with no source tasks',async()=>{
    const target=await family(1),source=await family(1),p=await payment(source);await deliverPayment(source,p);await manual(target,'manual:target');
    await env.DB.prepare('UPDATE families SET merged_into_id=?2,deleted_at=?3 WHERE id=?1').bind(source,target,at).run();
    const e:EventEnvelope<'family.merged'>={id:ulid(),name:'family.merged',payload:{sourceFamilyId:source,targetFamilyId:target},emittedBy:'families',at,attempts:0};
    await env.DB.prepare("INSERT INTO events(id,name,payload_json,emitted_by,at,status,attempts,updated_at) VALUES(?1,?2,?3,?4,?5,'pending',0,?5)").bind(e.id,e.name,JSON.stringify(e.payload),e.emittedBy,e.at).run();
    expect(await dispatchEvent(env,rt,e.id,now)).toBe('done');expect((await rows()).map(r=>r.status)).toEqual(['cancelled']);
  });
  it('does not recreate a terminal milestone moved from a merged ancestor',async()=>{
    const f=await family(3),source=await family(3);await manual(source,`followup_d3:${source}`);await env.DB.prepare("UPDATE tasks SET status='done',family_id=?2 WHERE dedupe_key=?1").bind(`followup_d3:${source}`,f).run();await env.DB.prepare('UPDATE families SET merged_into_id=?2,deleted_at=?3 WHERE id=?1').bind(source,f,at).run();await daily();await drain();expect(await rows()).toHaveLength(1);
  });
  it('does not recreate a followup from a delayed trial-reopened event after payment',async()=>{
    const f=await family(1);await stage(f,'trial_booked');await payment(f);const t=tx();const event:EventEnvelope<'family.stageChanged'>={id:ulid(),name:'family.stageChanged',emittedBy:'handler:pipeline.onTrialBooked',at,attempts:0,payload:{familyId:f,from:'lost',to:'trial_booked',at}};await onTrialReopened(event,{env,tx:t,now});await t.commitByRuntime();expect(await rows()).toEqual([]);
  });
  it('keeps new automatic cadence disabled on production until owner confirmation',async()=>{
    await family(1);const t=tx();await followupDaily({env:{...env,APP_ENV:'production'},tx:t,now,today});await t.commitByRuntime();expect(await rows()).toEqual([]);
  });
});

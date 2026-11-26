import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { startClock, INITIAL_CLOCK } from './clock';
import { createSimulationApi, seedAcademy, SEED, type Academy, type SimulationApi } from './seed';
import type { Finding } from './invariants';
import { def as tasks } from '../../src/modules/tasks/module';
import { def as subscriptions } from '../../src/modules/subscriptions/module';
import { daily as subscriptionDaily } from '../../src/modules/subscriptions/handlers';
import { stageTrialReminderBatch } from '../../src/modules/tasks/notification-enqueue';
import { drain, type DeliveryIntent, type DeliveryResult, type DrainContext, type NotificationAdapter } from '../../src/modules/tasks/notification-delivery';
import { createNotificationAdapterRegistry, resolveNotificationAdapter } from '../../src/modules/tasks/notification-adapters';
import { planReviewMarkers, readReviewMarkerSettings, type ReviewMarkerKind } from '../../src/modules/billing/review-markers';
import { TxImpl } from '../../src/worker/tx';
import { buildRuntime } from '../../src/worker/registry';
import { MODULES } from '../../src/worker/modules';
import { dispatchEvent, runOutbox } from '../../src/worker/outbox';
import { runJobBatch } from '../../src/worker/jobs';
import { ulid } from '../../src/shared/ulid';
import { cairoToday } from '../../src/shared/time';

type Clock = ReturnType<typeof startClock>;
type Family = Academy['families'][number];
type Trial = { id:string; updated_at:string; status:string };
type Queue = { id:string; trial_id:string; kind:string; status:string; attempts:number; scheduled_at:string; next_attempt_at:string; last_error_code:string|null; external_id:string|null };
type RequestRow = { id:string; created_at:string; status:string; decided_at:string|null; confirmed_payment_id:string|null };
const MIN=60_000, H=60*MIN, D=24*H;
const rt=()=>buildRuntime(MODULES);
const at=(clock:Clock,stamp:string)=>clock.advance(Date.parse(stamp)-clock.now().getTime());
const db=()=>env.DB;
async function all<T>(sql:string,...params:unknown[]):Promise<T[]>{return (await db().prepare(sql).bind(...params).all<T>()).results;}
async function one<T>(sql:string,...params:unknown[]):Promise<T>{const row=await db().prepare(sql).bind(...params).first<T>();if(!row)throw new Error('missing fixture/result: '+sql);return row;}
const count=async(sql:string,...params:unknown[])=>(await one<{n:number}>(sql,...params)).n;
async function apiCall<T>(api:SimulationApi,actor:string,path:string,status:number,body:unknown,method='POST'):Promise<T>{
  const r=await api<T>(method,path,actor,body);expect(r.status,JSON.stringify({path,body:r.body})).toBe(status);return r.body;
}
const version=(familyId:string)=>one<{updated_at:string}>('SELECT updated_at FROM families WHERE id=?',familyId);
async function eligible(api:SimulationApi,f:Family,zone:'America/New_York'|'Africa/Cairo'){
  await apiCall(api,f.salesId,`/families/${f.id}`,200,{expected_updated_at:(await version(f.id)).updated_at,language:'en',timezone:zone},'PATCH');
  const c=await one<{id:string;updated_at:string}>('SELECT id,updated_at FROM family_contacts WHERE family_id=? AND deleted_at IS NULL',f.id);
  await apiCall(api,f.salesId,`/families/${f.id}/contacts/${c.id}`,200,{expected_updated_at:c.updated_at,has_whatsapp:true},'PATCH');
}
async function book(api:SimulationApi,f:Family,teacherId:string,starts_at:string){
  return (await apiCall<{trial:Trial}>(api,f.salesId,'/trials',201,{child_id:f.children[0]!.id,teacher_id:teacherId,starts_at,duration_min:30})).trial;
}
async function stage(clock:Clock,ids:readonly string[]){
  const now=clock.now(),tx=new TxImpl({db:db(),module:tasks,actor:'cron:simulation_f3',now:()=>now,runtimeCommitOnly:true});
  const result=await stageTrialReminderBatch({env,tx,now},ids,'whatsapp');await tx.commitByRuntime();return result;
}
function drainContext(clock:Clock):DrainContext{return {db:db(),now:clock.now,transact:async(now,write)=>{
  const tx=new TxImpl({db:db(),module:tasks,actor:'cron:simulation_f3',now:()=>now,runtimeCommitOnly:true});await write(tx);await tx.commitByRuntime();
}};}
class FakeAdapter implements NotificationAdapter{
  calls:{trial_id:string;kind:string;at:string}[]=[];
  retryTrial:string|null=null;
  constructor(private clock:Clock){}
  async send(intent:DeliveryIntent):Promise<DeliveryResult>{
    this.calls.push({trial_id:intent.trial_id,kind:intent.kind,at:this.clock.now().toISOString()});
    return intent.trial_id===this.retryTrial?{status:'retryable'}:{status:'accepted',external_id:ulid()};
  }
}
function fakeOnly(fake:FakeAdapter):NotificationAdapter{
  const selected=resolveNotificationAdapter(createNotificationAdapterRegistry(fake),undefined);
  if(selected.mode!=='fake'||selected.adapter!==fake||selected.gate.allowed)throw new Error('fake-only gate failed');
  return selected.adapter;
}
const queue=(t:string,kind='trial_reminder_24h')=>one<Queue>('SELECT * FROM notification_queue WHERE trial_id=? AND kind=? AND channel=\'whatsapp\'',t,kind);
async function snapshot(tables:readonly string[],excludeRequestAudit=false){
  return Promise.all(tables.map(t=>all('SELECT * FROM '+t+(excludeRequestAudit&&t==='audit_log'?" WHERE entity<>'request'":'')+' ORDER BY '+(t==='event_handlers_done'?'event_id,handler':'id'))));
}
const requestAudits=()=>all<{id:string;action:string}>("SELECT * FROM audit_log WHERE entity='request' ORDER BY id");
const notificationTables=['notification_queue','tasks','audit_log','events','event_handlers_done'] as const;
const financialTables=['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','stage_history','audit_log','events'] as const;
const missingPaths=[
  {id:'SIM-F-022',check:'refund request missing path',evidence:'billing/module.ts has no refund route; billing/service.ts explicitly excludes refunds'},
  {id:'SIM-F-023',check:'invoice issuance and automatic overdue workflow missing path',evidence:'billing/module.ts exposes GET invoices only; billing/service.ts excludes invoice issuing'},
  {id:'SIM-F-035',check:'automatic notification scheduling/delivery missing path',evidence:'notification-enqueue.ts is an unwired bounded helper; tasks/module.ts registers only groupLinkCheck for every5m; notification-adapters.ts has no configured live provider'},
  {id:'SIM-F-036',check:'Q15 persistent review-marker processing missing path',evidence:'billing/review-markers.ts is an unwired pure planner; no writes, tasks or events; billing/module.ts has no marker hook'},
] as const;

it('F3: time advancement, fake delivery, Q15, late recording and DST',async()=>{
  const clock=startClock(),findings:Finding[]=[],metrics:Record<string,unknown>={};
  const check=async(id:string,label:string,fn:()=>Promise<void>)=>{try{await fn();}catch(error){findings.push({id,check:label,evidence:error instanceof Error?error.message:String(error)});}};
  try{
    const api=createSimulationApi(clock.now),academy=await seedAcademy(api,clock.now),runtime=rt(),fake=new FakeAdapter(clock),adapter=fakeOnly(fake),ctx=drainContext(clock);
    const family=(i:number)=>academy.families[i]!,teacher=(i:number)=>academy.teachers[i]!.id;
    const markerIds:string[]=[],invoiceIds:string[]=[],paymentInputs:unknown[]=[];
    await check('SIM-F-024','real pending requests against fictional overdue invoices',async()=>{
      for(let i=0;i<2;i++){
        const f=family(i),invoiceId=ulid(),stamp=clock.now().toISOString();
        // Invoice issuing is missing. Fixed local fixture, as in the existing billing HTTP tests; no price or totals computation.
        await db().prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?,?,'2026-01-01','2026-02-01','2026-01-14','USD',1000,0,1000,'open',?,?)").bind(invoiceId,f.id,stamp,stamp).run();
        const body={family_id:f.id,amount:1000,currency:'USD',paid_at:stamp,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:invoiceId,amount:1000}]};
        const r=await apiCall<{request_id:string;status:string}>(api,f.salesId,'/billing/payment-requests',200,body);
        expect(r.status).toBe('pending');markerIds.push(r.request_id);invoiceIds.push(invoiceId);paymentInputs.push(body);
      }
      expect(await count('SELECT COUNT(*) AS n FROM payments')).toBe(0);metrics.requests_created=markerIds.length;
    });
    const history=new Map<string,ReviewMarkerKind[]>();
    await check('SIM-F-025','Q15 boundaries, highest-only catch-up, replay and no financial side effects',async()=>{
      expect(markerIds).toHaveLength(2);
      const settings=await readReviewMarkerSettings(db()),created=Date.parse(INITIAL_CLOCK),sequence:string[][]=[],snap=await snapshot(financialTables);
      const rows=()=>all<RequestRow>('SELECT id,created_at,status,decided_at,confirmed_payment_id FROM payment_requests ORDER BY id');
      const plan=async(ids:readonly string[])=>planReviewMarkers((await rows()).filter(r=>ids.includes(r.id)).map(r=>({...r,recorded_markers:history.get(r.id)??[]})),clock.now(),settings);
      for(const [age,kind] of [[D-1,null],[D,'reminder'],[3*D-1,null],[3*D,'escalation'],[7*D-1,null],[7*D,'late']] as const){
        clock.advance(created+age-clock.now().getTime());
        const result=await plan([markerIds[0]!]);expect(result.skipped).toEqual([]);
        sequence.push(result.markers.map(m=>m.marker));
        if(kind===null)expect(result.markers).toEqual([]);
        else{
          expect(result.markers).toEqual([{item_id:markerIds[0],marker:kind,due_at:new Date(created+age).toISOString(),reason_code:'review_'+kind+'_due'}]);
          history.set(markerIds[0]!,[...(history.get(markerIds[0]!)??[]),kind]);
          expect(await plan([markerIds[0]!])).toEqual({markers:[],skipped:[]});
        }
      }
      const missed=await plan([markerIds[1]!]);
      expect(missed).toEqual({markers:[{item_id:markerIds[1],marker:'late',due_at:new Date(created+7*D).toISOString(),reason_code:'review_late_due'}],skipped:[]});
      history.set(markerIds[1]!,['late']);expect(await plan(markerIds)).toEqual({markers:[],skipped:[]});
      const after=await rows();metrics.review={sequence,catch_up:missed.markers.map(m=>m.marker),pending:after.filter(r=>r.status==='pending').length};
      expect(after.every(r=>r.status==='pending'&&r.decided_at===null&&r.confirmed_payment_id===null)).toBe(true);
      expect(await snapshot(financialTables)).toEqual(snap);
    });
    at(clock,'2026-01-23T12:00:00.000Z');
    await check('SIM-F-026','late payment manually confirmed, exact request replay and payment event replay',async()=>{
      const id=markerIds[0]!,f=family(0),body=paymentInputs[0];
      expect(id).toBeTruthy();const replay=await apiCall<{request_id:string;status:string}>(api,f.salesId,'/billing/payment-requests',200,body);
      expect(replay).toEqual({request_id:id,status:'pending'});
      const confirmed=await apiCall<{request_id:string;status:string;confirmed_payment_id:string}>(api,academy.admin,`/billing/payment-requests/${id}/confirm`,200,{});
      const payment=await one<{paid_at:string;created_at:string;amount:number;currency:string}>('SELECT paid_at,created_at,amount,currency FROM payments WHERE id=?',confirmed.confirmed_payment_id);
      const invoice=await one<{status:string;due_date:string}>('SELECT status,due_date FROM invoices WHERE id=?',invoiceIds[0]);
      const stageKey=await one<{stage_key:string}>('SELECT stage_key FROM families WHERE id=?',f.id);
      const event=await one<{id:string;status:string}>("SELECT id,status FROM events WHERE name='payment.recorded' AND json_extract(payload_json,'$.paymentId')=?",confirmed.confirmed_payment_id);
      const totals={payments:await count('SELECT COUNT(*) AS n FROM payments'),allocations:await count('SELECT COUNT(*) AS n FROM payment_allocations'),paidStages:await count("SELECT COUNT(*) AS n FROM stage_history WHERE family_id=? AND to_stage_key='paid'",f.id)};
      const settled=await snapshot([...financialTables,'event_handlers_done','families'],true),requestBefore=await requestAudits();
      const exactReplay=await apiCall<{request_id:string;status:string}>(api,f.salesId,'/billing/payment-requests',200,body);
      // Successful HTTP replay gets its own request audit, but must not repeat any domain audit or effect.
      const requestAfter=await requestAudits(),priorIds=new Set(requestBefore.map(r=>r.id)),added=requestAfter.filter(r=>!priorIds.has(r.id));
      expect(requestAfter.filter(r=>priorIds.has(r.id))).toEqual(requestBefore);
      expect(added).toHaveLength(1);expect(added[0]?.action).toBe('POST /api/billing/payment-requests');
      metrics.replay_request_audits=added.length;
      const retry=await api('POST',`/billing/payment-requests/${id}/confirm`,academy.admin,{});
      const eventReplay=await dispatchEvent(env,runtime,event.id,clock.now());
      const review=planReviewMarkers([{id,created_at:INITIAL_CLOCK,status:confirmed.status,recorded_markers:history.get(id)??[]}],clock.now(),await readReviewMarkerSettings(db()));
      metrics.late_payment={invoice:invoice.status,stage:stageKey.stage_key,paid_after_due:payment.paid_at.slice(0,10)>invoice.due_date,confirmed_at:payment.created_at,request_replay:exactReplay.status,decision_retry:retry.status,event_replay:eventReplay,...totals};
      expect(confirmed.status).toBe('confirmed');expect(payment).toEqual({paid_at:INITIAL_CLOCK,created_at:clock.now().toISOString(),amount:1000,currency:'USD'});
      expect(invoice.status).toBe('paid');expect(payment.paid_at.slice(0,10)>invoice.due_date).toBe(true);expect(stageKey.stage_key).toBe('paid');
      expect(event.status).toBe('done');expect(eventReplay).toBe('skipped');expect(totals).toEqual({payments:1,allocations:1,paidStages:1});
      expect(exactReplay).toEqual({request_id:id,status:'confirmed'});expect(retry.status).toBe(409);expect(review.markers).toEqual([]);
      expect(await snapshot([...financialTables,'event_handlers_done','families'],true)).toEqual(settled);
      expect(await requestAudits()).toEqual(requestAfter);
    });
    const trials:Trial[]=[];
    await check('SIM-F-027','book real reminder candidates and plan without early delivery or duplicate writes',async()=>{
      for(let i=0;i<4;i++){const f=family(i+2);await eligible(api,f,'Africa/Cairo');trials.push(await book(api,f,teacher(i),i===3?'2026-01-25T18:58:00.000Z':'2026-01-25T14:00:00.000Z'));}
      at(clock,'2026-01-24T13:50:00.000Z');
      const ids=trials.slice(0,3).map(t=>t.id),planned=await stage(clock,ids),before=await snapshot(notificationTables);
      const repeat=await stage(clock,ids),early=await drain(ctx,adapter);
      metrics.planning={rows:planned.rows.length,replay_rows:repeat.rows.length,early_calls:fake.calls.length};
      expect(planned.rows).toHaveLength(3);expect(planned.rows.every(r=>r.scheduled_at==='2026-01-24T14:00:00.000Z')).toBe(true);
      expect(repeat.rows).toEqual([]);expect(early.sent).toBe(0);expect(fake.calls).toEqual([]);expect(await snapshot(notificationTables)).toEqual(before);
    });
    at(clock,'2026-01-24T13:51:00.000Z');
    await check('SIM-F-028','parent opts out while queued; event cancels reminder before any send',async()=>{
      const f=family(2),t=trials[0]!;expect((await queue(t.id)).status).toBe('pending');
      await apiCall(api,f.salesId,`/families/${f.id}/opt-out`,200,{expected_updated_at:(await version(f.id)).updated_at,opt_out:true});
      const q=await queue(t.id),open=await count("SELECT COUNT(*) AS n FROM tasks WHERE family_id=? AND status='open' AND type_key='trial_reminder'",f.id);
      metrics.opt_out={queue:q.status,open_reminders:open,calls:fake.calls.filter(c=>c.trial_id===t.id).length};
      expect(q.status).toBe('cancelled');expect(open).toBe(0);
    });
    await check('SIM-F-029','cancel after planning; real cancel event and planner reconcile old intent',async()=>{
      const t=trials[1]!,f=family(3);expect((await queue(t.id)).status).toBe('pending');
      const r=await apiCall<{trial:Trial}>(api,f.salesId,`/trials/${t.id}/cancel`,200,{expected_updated_at:t.updated_at});
      const reconciliation=await stage(clock,[t.id]),q=await queue(t.id),open=await count("SELECT COUNT(*) AS n FROM tasks WHERE family_id=? AND status='open' AND type_key='trial_reminder'",f.id);
      metrics.cancel={trial:r.trial.status,queue:q.status,reconciled:reconciliation.cancelled,open_reminders:open};
      expect(r.trial.status).toBe('cancelled');expect(q.status).toBe('cancelled');expect(open).toBe(0);
      const e=await one<{id:string;status:string}>("SELECT id,status FROM events WHERE name='trial.cancelled' AND json_extract(payload_json,'$.trialId')=?",t.id);
      const before=await snapshot(notificationTables);expect(e.status).toBe('done');expect(await dispatchEvent(env,runtime,e.id,clock.now())).toBe('skipped');expect((await stage(clock,[t.id])).cancelled).toBe(0);expect(await snapshot(notificationTables)).toEqual(before);
    });
    at(clock,'2026-01-24T14:00:00.000Z');
    await check('SIM-F-030','eligible reminder sends once; opt-out/cancel remain unsent on re-run',async()=>{
      const result=await drain(ctx,adapter),settled=await snapshot(notificationTables),replay=await drain(ctx,adapter);
      const calls=fake.calls.map(c=>c.trial_id);metrics.delivery={sent:result.sent,replay_sent:replay.sent,calls:calls.length,opt_out_calls:calls.filter(id=>id===trials[0]?.id).length,cancelled_calls:calls.filter(id=>id===trials[1]?.id).length};
      expect(result.sent).toBe(1);expect(calls).toEqual([trials[2]!.id]);expect((await queue(trials[2]!.id)).status).toBe('sent');expect((await queue(trials[2]!.id)).attempts).toBe(1);
      expect((await queue(trials[0]!.id)).status).toBe('cancelled');expect((await queue(trials[1]!.id)).status).toBe('cancelled');expect(replay.sent).toBe(0);expect(await snapshot(notificationTables)).toEqual(settled);
    });
    at(clock,'2026-01-24T18:48:00.000Z');
    await check('SIM-F-031','retry scheduled at 21:03 Cairo is cancelled without a second adapter call',async()=>{
      const t=trials[3]!;fake.retryTrial=t.id;expect((await stage(clock,[t.id])).rows).toHaveLength(1);
      at(clock,'2026-01-24T18:58:00.000Z');const first=await drain(ctx,adapter),pending=await queue(t.id);
      expect(first.retry).toBe(1);expect(pending).toMatchObject({status:'pending',attempts:1,next_attempt_at:'2026-01-24T19:03:00.000Z',last_error_code:'adapter_retryable'});
      at(clock,'2026-01-24T19:03:00.000Z');const second=await drain(ctx,adapter),done=await queue(t.id),before=await snapshot(notificationTables);
      const calls=fake.calls.filter(c=>c.trial_id===t.id).length;metrics.quiet_retry={attempts:done.attempts,calls,status:done.status,reason:done.last_error_code,cancelled:second.cancelled};
      expect(second.cancelled).toBe(1);expect(done).toMatchObject({status:'cancelled',attempts:1,last_error_code:'quiet_hours',external_id:null});expect(calls).toBe(1);
      await drain(ctx,adapter);expect(await snapshot(notificationTables)).toEqual(before);expect(fake.calls.filter(c=>c.trial_id===t.id)).toHaveLength(1);fake.retryTrial=null;
    });
    at(clock,'2026-01-25T13:00:00.000Z');
    await check('SIM-F-032','next-day one-hour planning still suppresses opt-out and cancelled trial',async()=>{
      const ids=trials.slice(0,3).map(t=>t.id),result=await stage(clock,ids);
      expect(result.rows.map(r=>({id:r.trial_id,kind:r.kind}))).toEqual([{id:trials[2]!.id,kind:'trial_reminder_1h'}]);
      const delivery=await drain(ctx,adapter);metrics.next_day={planned:result.rows.length,sent:delivery.sent,suppressed_calls:fake.calls.filter(c=>c.trial_id===trials[0]?.id||c.trial_id===trials[1]?.id).length};
      expect(delivery.sent).toBe(1);expect(metrics.next_day).toMatchObject({suppressed_calls:0});
    });
    at(clock,'2026-02-25T12:00:00.000Z');
    const subs:string[]=[];
    await check('SIM-F-033','real weekly subscriptions and generation across US and Egyptian DST',async()=>{
      const pkg=await one<{id:string}>("SELECT id FROM packages WHERE key='m30_w2' AND active=1 AND deleted_at IS NULL");
      const stamp=clock.now().toISOString();
      // Same isolated fictional seed price as F2, not new price logic.
      await db().prepare("INSERT INTO price_list (id,package_id,currency,amount,effective_from,created_at,created_by,updated_at) VALUES ('sim_f3_price',?,'USD',4000,'2026-01-01',?,'seed:simulation',?)").bind(pkg.id,stamp,stamp).run();
      for(const [i,tz,start_local] of [[0,'America/New_York','10:00'],[1,'Africa/Cairo','16:00']] as const){
        const f=family(6+i);await eligible(api,f,tz);
        const r=await apiCall<{subscription:{id:string}}>(api,academy.admin,'/subscriptions',201,{child_id:f.children[0]!.id,teacher_id:teacher(4+i),package_id:pkg.id,currency:'USD',start_date:'2026-02-25',tz,schedules:[{weekday:0,start_local},{weekday:2,start_local}]});subs.push(r.subscription.id);
      }
      expect(subs).toHaveLength(2);
    });
    const dates=[
      {day:'2026-03-01',nyLesson:'15:00',egLesson:'14:00',nyTrial:'14:00',egTrial:'14:00'},
      {day:'2026-03-08',nyLesson:'14:00',egLesson:'14:00',nyTrial:'13:00',egTrial:'14:00'},
      {day:'2026-04-19',nyLesson:'14:00',egLesson:'14:00',nyTrial:'13:00',egTrial:'14:00'},
      {day:'2026-04-26',nyLesson:'14:00',egLesson:'13:00',nyTrial:'13:00',egTrial:'13:00'},
      {day:'2026-10-25',nyLesson:'14:00',egLesson:'13:00',nyTrial:'13:00',egTrial:'13:00'},
      {day:'2026-11-01',nyLesson:'15:00',egLesson:'14:00',nyTrial:'14:00',egTrial:'14:00'},
    ] as const;
    const lessonsObserved:unknown[]=[],remindersObserved:unknown[]=[];
    const generate=async()=>{
      const now=clock.now(),tx=new TxImpl({db:db(),module:subscriptions,actor:'cron:simulation_f3',now:()=>now,runtimeCommitOnly:true});
      await subscriptionDaily({env,tx,now,today:cairoToday(now)});await tx.commitByRuntime();
      const job=await one<{id:string}>("SELECT id FROM jobs WHERE type='subscriptions.generateLessons' AND status IN ('queued','running')");
      let result=await runJobBatch(env,runtime,job.id,now);
      for(let i=0;i<5&&result==='advanced';i++)result=await runJobBatch(env,runtime,job.id,now);
      expect(result,JSON.stringify(await one('SELECT * FROM jobs WHERE id=?',job.id))).toBe('done');
      const before=await snapshot(['lessons','lesson_conflicts','audit_log','jobs']);
      expect(await runJobBatch(env,runtime,job.id,now)).toBe('skipped');expect(await snapshot(['lessons','lesson_conflicts','audit_log','jobs'])).toEqual(before);
    };
    const iso=(day:string,hm:string)=>day+'T'+hm+':00.000Z';
    const local=(stamp:string,tz:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(stamp));
    for(const [i,date] of dates.entries()){
      if(i===2||i===4){
        at(clock,i===2?'2026-04-18T12:00:00.000Z':'2026-10-24T12:00:00.000Z');
        await check('SIM-F-033','daily subscription hook and real job runner: '+date.day,generate);
      }
      await check('SIM-F-033','materialized Sunday lesson UTC and stable wall time: '+date.day,async()=>{
        for(const [j,tz,hm,wanted] of [[0,'America/New_York',date.nyLesson,'10:00'],[1,'Africa/Cairo',date.egLesson,'16:00']] as const){
          const rows=await all<{starts_at:string;status:string;duration_min:number}>('SELECT starts_at,status,duration_min FROM lessons WHERE subscription_id=? AND local_date=? AND deleted_at IS NULL',subs[j],date.day);
          lessonsObserved.push({date:date.day,tz,rows});expect(rows).toEqual([{starts_at:iso(date.day,hm),status:'scheduled',duration_min:30}]);expect(local(rows[0]!.starts_at,tz)).toBe(wanted);
        }
      });
      await check('SIM-F-034','DST one-hour planner and fake delivery: '+date.day,async()=>{
        at(clock,iso(date.day,'11:00'));
        const candidates:{trial:Trial;tz:string;due:string;wall:string;trialWall:string;start:string}[]=[];
        for(const [j,tz,hm,wall,trialWall] of [[0,'America/New_York',date.nyTrial,'08:00','09:00'],[1,'Africa/Cairo',date.egTrial,'15:00','16:00']] as const){
          const f=family(8+j);if(i===0)await eligible(api,f,tz);
          const start=iso(date.day,hm),trial=await book(api,f,teacher(6+j),start);
          candidates.push({trial,tz,due:new Date(Date.parse(start)-H).toISOString(),wall,trialWall,start});
        }
        candidates.sort((a,b)=>a.due.localeCompare(b.due));
        for(const c of candidates){
          const due=Date.parse(c.due);clock.advance(due-10*MIN-clock.now().getTime()>0?due-10*MIN-clock.now().getTime():0);
          const p=await stage(clock,[c.trial.id]);expect(p.rows.map(r=>({kind:r.kind,scheduled_at:r.scheduled_at}))).toEqual([{kind:'trial_reminder_1h',scheduled_at:c.due}]);
          at(clock,c.due);const delivery=await drain(ctx,adapter),q=await queue(c.trial.id,'trial_reminder_1h');
          const calls=fake.calls.filter(call=>call.trial_id===c.trial.id);
          remindersObserved.push({date:date.day,tz:c.tz,utc:q.scheduled_at,local:local(q.scheduled_at,c.tz),status:q.status,calls:calls.length});
          expect(delivery.sent).toBe(1);expect(q).toMatchObject({status:'sent',attempts:1,scheduled_at:c.due});expect(calls).toEqual([{trial_id:c.trial.id,kind:'trial_reminder_1h',at:c.due}]);
          expect(local(q.scheduled_at,c.tz)).toBe(c.wall);expect(local(c.start,c.tz)).toBe(c.trialWall);expect((await stage(clock,[c.trial.id])).rows).toEqual([]);
        }
      });
    }
    metrics.dst_lessons=lessonsObserved;metrics.dst_reminders=remindersObserved;
    await check('SIM-F-037','final replay and consistency',async()=>{
      expect(lessonsObserved).toHaveLength(12);expect(remindersObserved).toHaveLength(12);
      expect(await count("SELECT COUNT(*) AS n FROM lesson_conflicts WHERE status='open'")).toBe(0);
      const run=await runOutbox(env,runtime,clock.now());expect(run.retry+run.failed).toBe(0);
      const before=await snapshot(notificationTables),calls=fake.calls.length,replay=await runOutbox(env,runtime,clock.now());
      expect(replay.done+replay.retry+replay.failed).toBe(0);await drain(ctx,adapter);expect(fake.calls).toHaveLength(calls);expect(await snapshot(notificationTables)).toEqual(before);
      metrics.final={adapter_calls:calls,unfinished_events:await count("SELECT COUNT(*) AS n FROM events WHERE status<>'done'"),queue_states:await all('SELECT status,COUNT(*) AS n FROM notification_queue GROUP BY status ORDER BY status')};
      expect(metrics.final).toMatchObject({adapter_calls:15,unfinished_events:0});
    });
  }catch(error){findings.push({id:'SIM-F-038',check:'unexpected F3 harness failure',evidence:error instanceof Error?error.message:String(error)});}
  finally{clock.restore();}
  console.log(JSON.stringify({phase:'F3',seed:SEED,metrics,findings,missingPaths}));
  expect(findings,JSON.stringify(findings)).toEqual([]);
},600_000);

import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '../../src/contracts/types';
import { MAX_EVENT_ATTEMPTS } from '../../src/contracts/events';
import { createApp } from '../../src/worker/app';
import { buildRuntime, type Runtime } from '../../src/worker/registry';
import { MODULES } from '../../src/worker/modules';
import { TxImpl } from '../../src/worker/tx';
import { dispatchEvent, runOutbox } from '../../src/worker/outbox';
import { runJobBatch } from '../../src/worker/jobs';
import { def as families } from '../../src/modules/families/module';
import { def as subscriptions } from '../../src/modules/subscriptions/module';
import { daily } from '../../src/modules/subscriptions/handlers';
import { cairoToday } from '../../src/shared/time';
import { ulid } from '../../src/shared/ulid';
import { startClock } from './clock';
import { createSimulationApi, seedAcademy, SEED, type Academy, type SimulationApi } from './seed';
import type { Finding } from './invariants';

type Clock=ReturnType<typeof startClock>;
type Family=Academy['families'][number];
type Reply={status:number;body:unknown};
type EventRow={id:string;status:string;attempts:number;locked_until:string|null};
type JobRow={status:string;cursor:string|null;progress:number;attempts:number;locked_until:string|null;error:string|null};
const db=()=>env.DB, MIN=60_000;
async function all<T>(sql:string,...args:unknown[]):Promise<T[]>{return (await db().prepare(sql).bind(...args).all<T>()).results;}
async function one<T>(sql:string,...args:unknown[]):Promise<T>{const r=await db().prepare(sql).bind(...args).first<T>();if(!r)throw Error('missing row: '+sql);return r;}
const count=async(sql:string,...args:unknown[])=>(await one<{n:number}>(sql,...args)).n;
const eventCount=(name:string,familyId:string)=>count("SELECT COUNT(*) AS n FROM events WHERE name=? AND json_extract(payload_json,'$.familyId')=?",name,familyId);
const auditCount=(entity:string,id:string,action:string)=>count('SELECT COUNT(*) AS n FROM audit_log WHERE entity=? AND entity_id=? AND action=?',entity,id,action);
const book=(f:Family,teacher_id:string,starts_at='2026-01-18T14:00:00.000Z')=>({child_id:f.children[0]!.id,teacher_id,starts_at,duration_min:30});
const statuses=(rs:readonly Reply[])=>rs.map(r=>r.status).sort((a,b)=>a-b);
function race(rs:readonly Reply[],success:number){expect(statuses(rs),JSON.stringify(rs)).toEqual([success,409]);const rejected=rs.find(r=>r.status===409);expect(rejected?.body).toMatchObject({error:{code:'conflict'}});}
async function snapshot(tables:readonly string[]){return Promise.all(tables.map(t=>all('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id,handler':'id'))));}
const eventFor=(id:string)=>one<EventRow>('SELECT id,status,attempts,locked_until FROM events WHERE id=?',id);
const jobFor=(id:string)=>one<JobRow>('SELECT status,cursor,progress,attempts,locked_until,error FROM jobs WHERE id=?',id);

// Same test-only identity seam as seed.ts. Only this isolated runtime's task handler is wrapped.
async function faultBooking(rt:Runtime,clock:Clock,f:Family,teacherId:string,startsAt?:string){
  if(env.APP_ENV!=='local')throw Error('simulation requires local test D1');
  const app=createApp(rt,{now:clock.now,resolvePrincipal:async(req,bindings)=>{
    const id=req.headers.get('x-simulation-user');if(!id)return null;
    const u=await bindings.DB.prepare('SELECT id,role FROM users WHERE id=? AND active=1 AND deleted_at IS NULL').bind(id).first<{id:string;role:Role}>();
    return u?{kind:'user',userId:u.id,role:u.role}:null;
  }});
  const ctx=createExecutionContext(),origin='https://wahy.test';
  const res=await app.fetch(new Request(origin+'/api/trials',{method:'POST',headers:{'content-type':'application/json',Origin:origin,'x-simulation-user':f.salesId},body:JSON.stringify(book(f,teacherId,startsAt))}),env,ctx);
  await waitOnExecutionContext(ctx);
  const body=await res.json() as {trial?:{id:string}};expect(res.status,JSON.stringify(body)).toBe(201);
  if(!body.trial)throw Error('fault booking did not return trial');
  return body.trial.id;
}
function failingOutbox(){
  const rt=buildRuntime(MODULES),bindings=rt.handlersByEvent.get('trial.booked');
  if(!bindings||!bindings.some(b=>b.key==='tasks.onTrialBooked'))throw Error('missing actual task handler');
  const observed:number[]=[];
  rt.handlersByEvent.set('trial.booked',bindings.map(b=>b.key!=='tasks.onTrialBooked'?b:{...b,fn:async(...[event,ctx]:Parameters<typeof b.fn>)=>{
    await b.fn(event,ctx);observed.push(ctx.tx.pending);ctx.tx.assert('SELECT 1 WHERE 0',[]);
  }}));
  return {rt,observed};
}

const reminders=(id:string)=>all<{id:string;dedupe_key:string}>("SELECT id,dedupe_key FROM tasks WHERE dedupe_key IN (?,?) ORDER BY dedupe_key",'trial_reminder_1h:'+id,'trial_reminder_24h:'+id);
const done=(eventId:string)=>all<{handler:string}>('SELECT handler FROM event_handlers_done WHERE event_id=? ORDER BY handler',eventId);
const findEvent=(trialId:string)=>one<EventRow>("SELECT id,status,attempts,locked_until FROM events WHERE name='trial.booked' AND json_extract(payload_json,'$.trialId')=?",trialId);
type CaseCtx={clock:Clock;api:SimulationApi;academy:Academy;rt:Runtime;f:(i:number)=>Family;t:(i:number)=>string;packageId:string;metrics:Record<string,unknown>};

describe.sequential('F4: concurrent HTTP operations, atomic rollback and retry/recovery',()=>{
  let academy:Academy,packageId:string;
  // Seed once per suite; scenarios use disjoint families/teachers and do not require another it() to succeed.
  beforeAll(async()=>{
    const clock=startClock();
    try{
      academy=await seedAcademy(createSimulationApi(clock.now),clock.now);
      packageId=(await one<{id:string}>("SELECT id FROM packages WHERE key='m30_w2' AND active=1 AND deleted_at IS NULL")).id;
      const stamp=clock.now().toISOString();
      await db().prepare("INSERT INTO price_list(id,package_id,currency,amount,effective_from,created_at,created_by,updated_at) VALUES(?,?,'USD',4000,'2026-01-01',?,'seed:simulation',?)").bind(ulid(),packageId,stamp,stamp).run();
    }catch(e){console.log(JSON.stringify({phase:'F4',seed:SEED,findings:[{id:'SIM-F-050',check:'unexpected F4 setup error',evidence:e instanceof Error?e.message:String(e)}]}));throw e;}
    finally{clock.restore();}
  },600_000);
  function scenario(id:string,label:string,offset:number,fn:(ctx:CaseCtx)=>Promise<void>){
    it(id+' '+label,async()=>{
      const clock=startClock(),findings:Finding[]=[],metrics:Record<string,unknown>={};
      try{
        clock.advance(offset);
        await fn({clock,api:createSimulationApi(clock.now),academy,rt:buildRuntime(MODULES),f:i=>academy.families[i]!,t:i=>academy.teachers[i]!.id,packageId,metrics});
      }catch(e){findings.push({id,check:label,evidence:e instanceof Error?e.message:String(e)});throw e;}
      finally{clock.restore();console.log(JSON.stringify({phase:'F4',seed:SEED,id,metrics,findings}));}
    },600_000);
  }
  scenario('SIM-F-039','two different children race for overlapping teacher intervals',MIN,async({api,f,t,metrics})=>{
    const a=f(0),b=f(1),rs=await Promise.all([api('POST','/trials',a.salesId,book(a,t(0))),api('POST','/trials',b.salesId,book(b,t(0),'2026-01-18T14:15:00.000Z'))]);
    const rows=await all<{id:string;family_id:string;status:string}>('SELECT id,family_id,status FROM trials WHERE teacher_id=?',t(0));
    metrics.teacher_race={statuses:statuses(rs),rows};race(rs,201);expect(rows).toHaveLength(1);
    const winner=rs[0]!.status===201?a:b,loser=winner===a?b:a;
    expect(rows[0]).toMatchObject({family_id:winner.id,status:'booked'});expect(await eventCount('trial.booked',winner.id)).toBe(1);expect(await eventCount('trial.booked',loser.id)).toBe(0);
    expect(await auditCount('trials',rows[0]!.id,'create')).toBe(1);
    expect(await one('SELECT stage_key FROM families WHERE id=?',winner.id)).toEqual({stage_key:'trial_booked'});
    expect(await one('SELECT stage_key FROM families WHERE id=?',loser.id)).toEqual({stage_key:'new_conversation'});
  });
  scenario('SIM-F-040','same child races across two teachers',2*MIN,async({api,f,t,metrics})=>{
    const a=f(2),rs=await Promise.all([api('POST','/trials',a.salesId,book(a,t(1))),api('POST','/trials',a.salesId,book(a,t(2)))]);
    const rows=await all<{id:string;teacher_id:string}>('SELECT id,teacher_id FROM trials WHERE child_id=?',a.children[0]!.id);
    metrics.child_race={statuses:statuses(rs),rows};race(rs,201);expect(rows).toHaveLength(1);expect(rows[0]!.teacher_id).toBe(rs[0]!.status===201?t(1):t(2));expect(await eventCount('trial.booked',a.id)).toBe(1);
  });
  scenario('SIM-F-041','stale family version cannot silently overwrite winning edit',3*MIN,async({clock,api,f,metrics})=>{
    const a=f(3),path='/families/'+a.id,old=await one<{updated_at:string;next_step:string}>('SELECT updated_at,next_step FROM families WHERE id=?',a.id),values=['SIM F4 edit A','SIM F4 edit B'];
    type Card={family:{id:string;updated_at:string;next_step:string}};
    const events=()=>all<{id:string;status:string;payload_json:string}>("SELECT id,status,payload_json FROM events WHERE name='family.updated' AND json_extract(payload_json,'$.familyId')=? ORDER BY id",a.id);
    const audits=()=>all<{id:string;before_json:string;after_json:string}>("SELECT id,before_json,after_json FROM audit_log WHERE entity='families' AND entity_id=? AND action='update' ORDER BY id",a.id);
    const priorEvents=await events(),priorAudits=await audits();
    // Seed emits one family.updated with fields=['children'] per child, not a PATCH.
    expect(priorEvents).toHaveLength(a.children.length);expect(priorEvents.every(e=>e.status==='done'&&JSON.parse(e.payload_json).familyId===a.id&&JSON.stringify(JSON.parse(e.payload_json).fields)===JSON.stringify(['children']))).toBe(true);
    const initial=await api<Card>('GET',path,a.salesId);expect(initial.status).toBe(200);expect(initial.body.family).toMatchObject({id:a.id,...old});
    expect(old.updated_at).not.toBe(clock.now().toISOString());
    const rs=await Promise.all(values.map(next_step=>api<Card>('PATCH',path,a.salesId,{expected_updated_at:initial.body.family.updated_at,next_step})));
    const row=await one<{next_step:string;updated_at:string}>('SELECT next_step,updated_at FROM families WHERE id=?',a.id),afterEvents=await events(),afterAudits=await audits();
    const eventIds=new Set(priorEvents.map(e=>e.id)),auditIds=new Set(priorAudits.map(e=>e.id)),addedEvents=afterEvents.filter(e=>!eventIds.has(e.id)),addedAudits=afterAudits.filter(e=>!auditIds.has(e.id));
    metrics.family_race={statuses:statuses(rs),row,old_version:old.updated_at,seed_events:priorEvents.length,event_delta:addedEvents.length,audit_delta:addedAudits.length,static_gap:'timestamp token can repeat if write time equals stored updated_at; not tested here'};
    race(rs,200);
    const winner=rs[0]!.status===200?0:1;
    expect(row).toEqual({next_step:values[winner],updated_at:clock.now().toISOString()});expect(row.updated_at).not.toBe(old.updated_at);
    expect(rs[winner]!.body.family).toMatchObject({id:a.id,...row});
    expect(afterEvents.filter(e=>eventIds.has(e.id))).toEqual(priorEvents);expect(afterAudits.filter(e=>auditIds.has(e.id))).toEqual(priorAudits);
    expect(addedEvents).toHaveLength(1);expect(addedEvents[0]!.status).toBe('done');expect(JSON.parse(addedEvents[0]!.payload_json)).toEqual({familyId:a.id,fields:['next_step']});
    expect(addedAudits).toHaveLength(1);expect(JSON.parse(addedAudits[0]!.before_json)).toEqual({next_step:old.next_step});expect(JSON.parse(addedAudits[0]!.after_json)).toEqual({next_step:row.next_step});
    const snap=await snapshot(['families','events','audit_log','event_handlers_done']);
    const stale=await api('PATCH',path,a.salesId,{expected_updated_at:old.updated_at,next_step:'SIM F4 stale'});expect(stale.status).toBe(409);expect(stale.body).toMatchObject({error:{code:'conflict'}});expect(await snapshot(['families','events','audit_log','event_handlers_done'])).toEqual(snap);
  });
  scenario('SIM-F-042','same stage predecessor permits one transition only',4*MIN,async({api,f,metrics})=>{
    const a=f(4),path='/pipeline/families/'+a.id,body={to_stage_key:'qualified',expected_last_history_id:null};
    const rs=await Promise.all([api('POST',path+'/move',a.salesId,body),api('POST',path+'/move',a.salesId,body)]);
    const rows=await all<{id:string;from_stage_key:string;to_stage_key:string;prev_id:string|null}>('SELECT id,from_stage_key,to_stage_key,prev_id FROM stage_history WHERE family_id=?',a.id);
    metrics.stage_race={statuses:statuses(rs),rows};race(rs,200);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({from_stage_key:'new_conversation',to_stage_key:'qualified',prev_id:null});
    expect(await auditCount('stage_history',rows[0]!.id,'create')).toBe(1);expect(await eventCount('family.stageChanged',a.id)).toBe(1);expect(await eventCount('family.qualified',a.id)).toBe(1);expect(await one('SELECT stage_key FROM families WHERE id=?',a.id)).toEqual({stage_key:'qualified'});
  });
  scenario('SIM-F-043','duplicate concurrent enrollment produces one schedule and lesson set',5*MIN,async({api,academy,f,t,packageId,metrics})=>{
    const a=f(5),body={child_id:a.children[0]!.id,teacher_id:t(3),package_id:packageId,currency:'USD',start_date:'2026-01-19',tz:'Africa/Cairo',schedules:[{weekday:1,start_local:'16:00'},{weekday:2,start_local:'16:00'}]};
    const rs=await Promise.all([api('POST','/subscriptions',academy.admin,body),api('POST','/subscriptions',academy.admin,body)]);
    const rows=await all<{id:string;status:string}>('SELECT id,status FROM subscriptions WHERE child_id=?',a.children[0]!.id);
    metrics.enrollment_race={statuses:statuses(rs),rows};race(rs,201);expect(rows).toHaveLength(1);const subId=rows[0]!.id;expect(rows[0]!.status).toBe('active');
    expect(await count('SELECT COUNT(*) AS n FROM schedules WHERE subscription_id=? AND deleted_at IS NULL',subId)).toBe(2);
    expect(await count('SELECT COUNT(*) AS n FROM lessons WHERE subscription_id=? AND deleted_at IS NULL',subId)).toBe(4);
    expect(await auditCount('subscriptions',subId,'create')).toBe(1);expect(await eventCount('subscription.created',a.id)).toBe(1);
  });
  scenario('SIM-F-044','trial versus recurring enrollment for same teacher and UTC interval',6*MIN,async({api,academy,f,t,packageId,metrics})=>{
    expect(packageId).toBeTruthy();const a=f(6),b=f(7),teacher=t(4);
    const rs=await Promise.all([api('POST','/trials',a.salesId,book(a,teacher)),api('POST','/subscriptions',academy.admin,{child_id:b.children[0]!.id,teacher_id:teacher,package_id:packageId,currency:'USD',start_date:'2026-01-18',tz:'Africa/Cairo',schedules:[{weekday:0,start_local:'16:00'},{weekday:2,start_local:'16:00'}]})]);
    const trials=await count('SELECT COUNT(*) AS n FROM trials WHERE teacher_id=?',teacher),subs=await count('SELECT COUNT(*) AS n FROM subscriptions WHERE teacher_id=?',teacher);
    metrics.cross_booking={statuses:statuses(rs),trials,subs};race(rs,201);expect([trials,subs]).toEqual(rs[0]!.status===201?[1,0]:[0,1]);expect(await eventCount('trial.booked',a.id)).toBe(trials);expect(await eventCount('subscription.created',b.id)).toBe(subs);
  });
  scenario('SIM-F-045','duplicate request and competing confirmations cannot duplicate or over-allocate payment',7*MIN,async({clock,api,academy,f,metrics})=>{
    const a=f(8),invoice=ulid(),stamp=clock.now().toISOString();
    // Invoice creation is missing; same fixed fictional invoice pattern as F3, no calculation.
    await db().prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?,?,'2026-01-01','2026-02-01','2026-01-14','USD',1000,0,1000,'open',?,?)").bind(invoice,a.id,stamp,stamp).run();
    const body={family_id:a.id,amount:1000,currency:'USD',paid_at:stamp,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:invoice,amount:1000}]};
    type Created={request_id:string;status:string};
    const rs=await Promise.all([api<Created>('POST','/billing/payment-requests',a.salesId,body),api<Created>('POST','/billing/payment-requests',a.salesId,body)]);
    metrics.payment_create_race={statuses:statuses(rs),bodies:rs.map(r=>r.body)};expect(statuses(rs),JSON.stringify(rs)).toEqual([200,200]);expect(rs[0]!.body).toEqual(rs[1]!.body);expect(rs[0]!.body.status).toBe('pending');expect(await count('SELECT COUNT(*) AS n FROM payment_requests WHERE family_id=?',a.id)).toBe(1);expect(await count('SELECT COUNT(*) AS n FROM payment_request_allocations WHERE request_id=?',rs[0]!.body.request_id)).toBe(1);expect(await auditCount('payment_requests',rs[0]!.body.request_id,'create')).toBe(1);
    const second=await api<Created>('POST','/billing/payment-requests',a.salesId,{...body,idempotency_key:crypto.randomUUID()});expect(second.status,JSON.stringify(second.body)).toBe(200);expect(second.body.status).toBe('pending');expect(second.body.request_id).not.toBe(rs[0]!.body.request_id);
    expect(await count('SELECT COUNT(*) AS n FROM payments WHERE family_id=?',a.id)).toBe(0);
    const ids=[rs[0]!.body.request_id,second.body.request_id];
    const decisions=await Promise.all(ids.map(id=>api('POST','/billing/payment-requests/'+id+'/confirm',academy.admin,{})));
    const requests=await all<{id:string;status:string;confirmed_payment_id:string|null}>('SELECT id,status,confirmed_payment_id FROM payment_requests WHERE family_id=? ORDER BY id',a.id);
    const payments=await all<{id:string;amount:number;currency:string}>('SELECT id,amount,currency FROM payments WHERE family_id=?',a.id);
    const allocations=await all('SELECT payment_id,amount,currency FROM payment_allocations WHERE invoice_id=?',invoice);
    metrics.payment_confirm_race={statuses:statuses(decisions),requests,payments,allocations};race(decisions,200);
    const winner=ids[decisions[0]!.status===200?0:1],loser=ids[decisions[0]!.status===200?1:0];expect(payments).toHaveLength(1);expect(payments[0]).toMatchObject({amount:1000,currency:'USD'});
    expect(requests).toHaveLength(2);expect(requests.find(r=>r.id===winner)).toMatchObject({status:'confirmed',confirmed_payment_id:payments[0]!.id});expect(requests.find(r=>r.id===loser)).toMatchObject({status:'pending',confirmed_payment_id:null});
    expect(allocations).toEqual([{payment_id:payments[0]!.id,amount:1000,currency:'USD'}]);expect(await one('SELECT status FROM invoices WHERE id=?',invoice)).toEqual({status:'paid'});
    expect(await eventCount('payment.recorded',a.id)).toBe(1);expect(await auditCount('payments',payments[0]!.id,'create')).toBe(1);expect(await auditCount('payment_requests',winner!,'confirm')).toBe(1);expect(await auditCount('payment_requests',loser!,'confirm')).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM stage_history WHERE family_id=? AND to_stage_key='paid'",a.id)).toBe(1);expect(await one('SELECT stage_key FROM families WHERE id=?',a.id)).toEqual({stage_key:'paid'});
    const snap=await snapshot(['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','stage_history','audit_log','events']);
    const retry=await api('POST','/billing/payment-requests/'+winner+'/confirm',academy.admin,{});expect(retry.status).toBe(409);expect(await snapshot(['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','stage_history','audit_log','events'])).toEqual(snap);
  });
  scenario('SIM-F-046','actual D1 batch rollback after staged domain write, audit and event',8*MIN,async({clock,f,metrics})=>{
    const a=f(9),tables=['families','family_contacts','audit_log','events'] as const,before=await snapshot(tables),tx=new TxImpl({db:db(),module:families,actor:`user:${a.salesId}`,now:clock.now});
    tx.run('UPDATE families SET next_step=?,updated_at=? WHERE id=?',['SIM F4 rollback',clock.now().toISOString(),a.id],{entity:'families',entityId:a.id,action:'update',after:{next_step:'SIM F4 rollback'}});
    tx.emit('family.updated',{familyId:a.id,fields:['next_step']});
    const invalidId=ulid();tx.run('INSERT INTO family_contacts(id) VALUES(?)',[invalidId],{entity:'family_contacts',entityId:invalidId,action:'create'});
    await expect(tx.commit()).rejects.toThrow(/constraint/i);expect(await snapshot(tables)).toEqual(before);metrics.atomic_rollback='domain, audit and event unchanged';
  });
  scenario('SIM-F-047','real task handler fails after staging; concurrent retry recovers once',9*MIN,async({clock,rt,f,t,metrics})=>{
    const fault=failingOutbox(),taskKey='tasks.onTrialBooked';
    const a=f(10),trial=await faultBooking(fault.rt,clock,a,t(5)),event=await findEvent(trial);
    expect(event).toMatchObject({status:'failed',attempts:1,locked_until:null});expect(fault.observed[0]).toBeGreaterThan(0);expect(await reminders(trial)).toEqual([]);expect(await done(event.id)).toEqual([{handler:'pipeline.onTrialBooked'}]);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND json_extract(after_json,'$.dedupe_key') IN (?,?)",'trial_reminder_1h:'+trial,'trial_reminder_24h:'+trial)).toBe(0);
    clock.advance(MIN);const rs=await Promise.all([dispatchEvent(env,rt,event.id,clock.now()),dispatchEvent(env,rt,event.id,clock.now())]);expect([...rs].sort()).toEqual(['done','skipped']);
    await runOutbox(env,rt,clock.now());expect(await eventFor(event.id)).toMatchObject({status:'done',attempts:1,locked_until:null});expect(await done(event.id)).toEqual([{handler:'pipeline.onTrialBooked'},{handler:taskKey}]);
    const tasks=await reminders(trial);expect(tasks.map(x=>x.dedupe_key)).toEqual(['trial_reminder_1h:'+trial,'trial_reminder_24h:'+trial]);for(const task of tasks)expect(await auditCount('tasks',task.id,'create')).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM stage_history WHERE family_id=? AND to_stage_key='trial_booked'",a.id)).toBe(1);expect(await one('SELECT stage_key FROM families WHERE id=?',a.id)).toEqual({stage_key:'trial_booked'});
    const settled=await snapshot(['tasks','events','event_handlers_done','audit_log','stage_history']);expect(await dispatchEvent(env,rt,event.id,clock.now())).toBe('skipped');expect(await snapshot(['tasks','events','event_handlers_done','audit_log','stage_history'])).toEqual(settled);
    expect(fault.observed).toHaveLength(1);metrics.outbox={recovery:rs,reminders:tasks.length};
  });
  scenario('SIM-F-048','real lesson generation job rolls back failed batch, then retries without duplicate effects',20*MIN,async({clock,api,academy,rt,f,t,packageId,metrics})=>{
    const a=f(12),body={child_id:a.children[0]!.id,teacher_id:t(7),package_id:packageId,currency:'USD',start_date:'2026-01-19',tz:'Africa/Cairo',schedules:[{weekday:1,start_local:'16:00'},{weekday:2,start_local:'16:00'}]};
    const enrolled=await api<{subscription:{id:string}}>('POST','/subscriptions',academy.admin,body);expect(enrolled.status,JSON.stringify(enrolled.body)).toBe(201);const subId=enrolled.body.subscription.id;
    clock.advance(Date.parse('2026-01-29T12:00:00.000Z')-clock.now().getTime());
    const now=clock.now(),tx=new TxImpl({db:db(),module:subscriptions,actor:'cron:simulation_f4',now:()=>now,runtimeCommitOnly:true});
    await daily({env,tx,now,today:cairoToday(now)});await tx.commitByRuntime();
    const job=await one<{id:string}>("SELECT id FROM jobs WHERE type='subscriptions.generateLessons' AND status IN ('queued','running')"),initial=await jobFor(job.id);
    const fault=buildRuntime(MODULES),reg=fault.jobs.get('subscriptions.generateLessons');if(!reg)throw Error('missing actual generation job');
    let staged=0;fault.jobs.set('subscriptions.generateLessons',{...reg,fn:async(...[j,ctx]:Parameters<typeof reg.fn>)=>{
      const result=await reg.fn(j,ctx);staged=ctx.tx.pending;
      const invalidId=ulid();ctx.tx.run('INSERT INTO lessons(id) VALUES(?)',[invalidId],{entity:'lessons',entityId:invalidId,action:'create'});return result;
    }});
    const tables=['subscriptions','lessons','lesson_conflicts','audit_log','events'] as const,before=await snapshot(tables),lessonCount=await count('SELECT COUNT(*) AS n FROM lessons');
    expect(await runJobBatch(env,fault,job.id,now)).toBe('error');expect(staged).toBeGreaterThan(0);expect(await snapshot(tables)).toEqual(before);
    const failed=await jobFor(job.id);expect(failed).toMatchObject({status:'running',cursor:initial.cursor,progress:initial.progress,attempts:1,locked_until:null});expect(failed.error).toMatch(/constraint/i);
    clock.advance(MIN);const rs=await Promise.all([runJobBatch(env,rt,job.id,clock.now()),runJobBatch(env,rt,job.id,clock.now())]);expect([...rs].sort()).toEqual(['done','skipped']);
    const end=await jobFor(job.id),created=(await count('SELECT COUNT(*) AS n FROM lessons'))-lessonCount;expect(created).toBeGreaterThan(0);expect(end).toMatchObject({status:'done',progress:initial.progress+created,attempts:0,locked_until:null,error:null});
    expect(await count("SELECT COUNT(*) AS n FROM lessons WHERE subscription_id=? AND local_date='2026-02-02' AND deleted_at IS NULL",subId)).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM (SELECT schedule_id,local_date FROM lessons WHERE schedule_id IS NOT NULL AND deleted_at IS NULL GROUP BY schedule_id,local_date HAVING COUNT(*)>1)')).toBe(0);
    const settled=await snapshot([...tables,'jobs']);expect(await runJobBatch(env,rt,job.id,clock.now())).toBe('skipped');expect(await snapshot([...tables,'jobs'])).toEqual(settled);metrics.job={failure:failed,recovery:rs,created,end};
  });
  scenario('SIM-F-049','terminal outbox failure alerts once; no runnable unfinished work',Date.parse('2026-01-29T13:00:00.000Z')-Date.parse('2026-01-15T12:00:00.000Z'),async({clock,rt,f,t,metrics})=>{
    const fault=failingOutbox();
    const b=f(11),badTrial=await faultBooking(fault.rt,clock,b,t(6),'2026-02-01T14:00:00.000Z'),bad=await findEvent(badTrial);expect(bad).toMatchObject({status:'failed',attempts:1});
    const retries:string[]=[];for(let i=2;i<=MAX_EVENT_ATTEMPTS;i++){clock.advance(MIN);const r=await dispatchEvent(env,fault.rt,bad.id,clock.now());retries.push(r);expect(r).toBe(i===MAX_EVENT_ATTEMPTS?'failed':'retry');}
    expect(await eventFor(bad.id)).toMatchObject({status:'failed',attempts:MAX_EVENT_ATTEMPTS,locked_until:null});expect(await reminders(badTrial)).toEqual([]);expect(await done(bad.id)).toEqual([{handler:'pipeline.onTrialBooked'}]);expect(fault.observed).toHaveLength(MAX_EVENT_ATTEMPTS);expect(fault.observed.every(n=>n>0)).toBe(true);
    const alert=await one<{id:string;scope:string;type_key:string}>('SELECT id,scope,type_key FROM tasks WHERE dedupe_key=?','event_failed:'+bad.id);expect(alert).toMatchObject({scope:'system',type_key:'system_alert'});expect(await auditCount('tasks',alert.id,'create')).toBe(1);
    await runOutbox(env,rt,clock.now());const final=await snapshot(['tasks','events','event_handlers_done','audit_log']);expect(await dispatchEvent(env,rt,bad.id,clock.now())).toBe('skipped');await runOutbox(env,rt,clock.now());expect(await snapshot(['tasks','events','event_handlers_done','audit_log'])).toEqual(final);
    metrics.outbox_terminal={terminal_retries:retries,terminal_attempts:MAX_EVENT_ATTEMPTS,alert:alert.id};
    const pending=await all('SELECT id,status,attempts FROM events WHERE status<>? ORDER BY id','done');metrics.unfinished_events=pending;
    expect(pending).toEqual([{id:bad.id,status:'failed',attempts:MAX_EVENT_ATTEMPTS}]);expect(await count("SELECT COUNT(*) AS n FROM jobs WHERE status<>'done'")).toBe(0);
  });
  scenario('SIM-F-050','harness seed and local runtime are valid',0,async({academy,clock,packageId,metrics})=>{
    expect(env.APP_ENV).toBe('local');expect(clock.now().toISOString()).toBe('2026-01-15T12:00:00.000Z');
    expect(academy.families).toHaveLength(100);expect(academy.teachers).toHaveLength(20);expect(academy.staff).toHaveLength(29);
    const census={families:await count('SELECT COUNT(*) AS n FROM families'),children:await count('SELECT COUNT(*) AS n FROM children'),teachers:await count('SELECT COUNT(*) AS n FROM teachers'),users:await count('SELECT COUNT(*) AS n FROM users')};metrics.census=census;
    expect(census).toEqual({families:100,children:150,teachers:20,users:29});expect(await count("SELECT COUNT(*) AS n FROM price_list WHERE package_id=? AND currency='USD' AND amount=4000",packageId)).toBe(1);
  });
});

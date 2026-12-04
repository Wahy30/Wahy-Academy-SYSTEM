// N3: fixed-clock fake-only delivery, real D1/Tasks transactions. No provider/network.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { drain, DELIVERY_BATCH_LIMIT, LEASE_MS, MAX_BACKOFF_MINUTES, retryDelayMinutes, type DeliveryIntent, type DeliveryResult, type DrainContext, type NotificationAdapter } from '../src/modules/tasks/notification-delivery';
import { PLANNING_WINDOW_MS, REMINDER_SETTING_KEYS } from '../src/modules/tasks/notification-planner';
import { stageTrialReminderBatch } from '../src/modules/tasks/notification-enqueue';
import { def as tasks } from '../src/modules/tasks/module';
import { TxImpl } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
import { createCard, frt, req, resetFamilies } from './support/families-harness';
import { addDays, CAIRO_TZ, localDate } from '../src/shared/time';
import { dispatchEvent } from '../src/worker/outbox';

const base='2026-01-15T14:00:00.000Z',start='2026-01-16T14:00:00.000Z',ms=Date.parse(base),minute=60_000;
const iso=(n:number)=>new Date(n).toISOString(),clock=(n=ms)=>new Date(n);
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const queue=()=>rows('notification_queue');
const item=(id:string)=>env.DB.prepare('SELECT * FROM notification_queue WHERE id=?1').bind(id).first<Record<string,unknown>>();
const alerts=async()=>(await env.DB.prepare("SELECT * FROM tasks WHERE type_key='system_alert' AND dedupe_key LIKE 'notification_dead_letter:%' ORDER BY id").all()).results;
const audit=async(id:string)=>(await env.DB.prepare("SELECT action,before_json,after_json FROM audit_log WHERE entity='notification_queue' AND entity_id=?1").bind(id).all<{action:string;before_json:string|null;after_json:string|null}>()).results;
const snapshot=()=>Promise.all(['notification_queue','tasks','audit_log','payments','invoices','payment_requests','subscriptions','events'].map(rows));
const settingKeys=[...REMINDER_SETTING_KEYS,'notifications.max_send_attempts','notifications.retry_backoff_base_minutes'];
async function clean(){
  const guards=(await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name='notification_queue' ORDER BY name").all<{name:string;sql:string}>()).results,del=guards.find(g=>g.name==='notification_queue_no_delete');
  if(!del)throw new Error('missing queue delete guard');
  await env.DB.batch([env.DB.prepare('DROP TRIGGER notification_queue_no_delete'),env.DB.prepare('DELETE FROM notification_queue'),env.DB.prepare(del.sql),env.DB.prepare('DELETE FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(settingKeys))]);
  expect((await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name='notification_queue' ORDER BY name").all()).results).toEqual(guards);
}
async function set(key:string,n:number){await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json',ulid(),key,JSON.stringify(n),base);}
function context(now=ms):DrainContext{
  return {db:env.DB,now:()=>clock(now),transact:async(at,stage)=>{
    const tx=new TxImpl({db:env.DB,module:tasks,actor:'cron:notification_test',now:()=>at,runtimeCommitOnly:true});
    await stage(tx);await tx.commitByRuntime();
  }};
}
async function fixture(trialStart=start){
  const f=(await createCard('+12125550180')).family.id,c=ulid(),teacher=ulid(),t=ulid();
  await env.DB.batch([
    env.DB.prepare("UPDATE families SET language='en',timezone='America/New_York' WHERE id=?1").bind(f),
    env.DB.prepare('UPDATE family_contacts SET has_whatsapp=1 WHERE family_id=?1').bind(f),
    env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)").bind(teacher,base),
    env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)").bind(c,f,base),
    env.DB.prepare("INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?6,?6)").bind(t,c,f,teacher,trialStart,base)
  ]);return {f,t};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
async function plan(x:Fixture,now=ms,channel:'whatsapp'|'email'='whatsapp'){
  const at=clock(now),tx=new TxImpl({db:env.DB,module:tasks,actor:'cron:notification_test',now:()=>at,runtimeCommitOnly:true});
  const result=await stageTrialReminderBatch({env,tx,now:at},[x.t],channel);await tx.commitByRuntime();return result;
}
async function seed(channel:'whatsapp'|'email'='whatsapp'){
  const x=await fixture();expect((await plan(x,ms,channel)).rows).toHaveLength(1);
  const q=(await queue())[0]!;return {...x,id:q.id as string};
}
type Step='accepted'|'retryable'|'permanent'|'unavailable'|'throw'|'invalid';
class Fake implements NotificationAdapter{
  calls:DeliveryIntent[]=[];accepted=new Map<string,string>();steps:Step[];
  constructor(...steps:Step[]){this.steps=steps;}
  async send(intent:DeliveryIntent):Promise<DeliveryResult>{
    this.calls.push(intent);
    const prior=this.accepted.get(intent.dedupe_key);
    if(prior)return {status:'accepted',external_id:prior};
    const step=this.steps.shift()??'accepted';
    if(step==='throw')throw new Error('FAKE_PRIVATE_ERROR +12125550180 fake.parent@example.test');
    if(step==='invalid')return {status:'accepted',external_id:'FAKE_PRIVATE_ERROR'};
    if(step!=='accepted')return {status:step};
    const external_id=ulid();this.accepted.set(intent.dedupe_key,external_id);return {status:'accepted',external_id};
  }
}
const noWork={sent:0,retry:0,dead_letter:0,cancelled:0,recovered:0,lost:0};
const lease=async(id:string,attempts=1,until=iso(ms+LEASE_MS))=>{
  await run("UPDATE notification_queue SET status='leased',attempts=?2,lease_token=?3,lease_until=?4 WHERE id=?1",id,attempts,ulid(),until);
};
const gate=()=>{let release!:()=>void;const wait=new Promise<void>(resolve=>{release=resolve;});return {wait,release};};
describe('N3 delivery state machine with fake adapter only',()=>{
  beforeEach(async()=>{await clean();await resetFamilies();});afterEach(clean);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it('real family erasure blocks a queued reminder before delayed outbox handlers run',async()=>{
    const phone='+12125550180',parent='Fake Erasure Parent',childName='Fake Erasure Child';
    const f=(await createCard(phone,{parent_name:parent,language:'en',timezone:'America/New_York',contacts:[{phone,relation:'mother',has_whatsapp:true}]})).family.id;
    const child=await req('POST','/families/'+f+'/children','admin',{name:childName});expect(child.status).toBe(201);
    const childId=child.json.children[0].id as string;
    const teacher=await req('POST','/teachers','admin',{name:'Fake Erasure Teacher',gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,user_id:'u_teacher'});expect(teacher.status).toBe(201);
    const teacherId=teacher.json.teacher.id as string,day=addDays(localDate(new Date(),CAIRO_TZ),14),trialStart=day+'T14:00:00.000Z',due=Date.parse(trialStart)-24*60*minute;
    for(let weekday=0;weekday<7;weekday++)expect((await req('POST','/teachers/'+teacherId+'/availability','admin',{weekday,start_local:'00:00',end_local:'24:00'})).status).toBe(201);
    // Test seam: defer only event claims; real route transactions, audit and database guards still execute.
    const real=env.DB,proxy=Object.create(real) as D1Database;
    proxy.prepare=sql=>sql.includes('UPDATE events SET locked_until = ?2, updated_at = ?3')
      ?real.prepare('SELECT id FROM events WHERE id=?1 AND ?2 IS NULL AND ?3 IS NULL AND ?4 IS NULL')
      :real.prepare(sql);
    proxy.batch=real.batch.bind(real);
    const booked=await req('POST','/trials','sales',{child_id:childId,teacher_id:teacherId,starts_at:trialStart,duration_min:30},{DB:proxy});expect(booked.status).toBe(201);
    const t=booked.json.trial.id as string;
    const event=async(name:string)=>env.DB.prepare('SELECT id,status,payload_json FROM events WHERE name=?1 AND json_extract(payload_json,\'$.familyId\')=?2').bind(name,f).first<{id:string;status:string;payload_json:string}>();
    const booking=await event('trial.booked');expect(booking?.status).toBe('pending');expect(JSON.parse(booking!.payload_json)).toEqual({trialId:t,familyId:f,childId,teacherId,startsAt:trialStart});
    const planned=await plan({f,t},due);expect(planned.rows).toHaveLength(1);
    const q=(await queue())[0]!;expect(q).toMatchObject({family_id:f,trial_id:t,status:'pending',attempts:0,kind:'trial_reminder_24h'});
    const noPersonal=(value:unknown)=>{const json=JSON.stringify(value);for(const v of [parent,childName,phone,phone.slice(1),'fake.parent@example.test'])expect(json).not.toContain(v);};
    noPersonal(booking!.payload_json);noPersonal(planned.rows);noPersonal(q);
    const current=await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(f).first<{updated_at:string}>();
    expect((await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:current!.updated_at},{DB:proxy})).status).toBe(200);
    const erased=await event('family.anonymized');expect(erased?.status).toBe('pending');expect(JSON.parse(erased!.payload_json)).toEqual({familyId:f});
    expect(await item(q.id as string)).toMatchObject({status:'pending',attempts:0});
    const fake=new Fake();expect(await drain(context(due),fake)).toEqual({...noWork,cancelled:1});expect(fake.calls).toEqual([]);
    expect(await item(q.id as string)).toMatchObject({status:'cancelled',attempts:0,last_error_code:'family_unavailable',external_id:null});
    expect(await dispatchEvent(env,frt,booking!.id)).toBe('done');expect(await dispatchEvent(env,frt,erased!.id)).toBe('done');
    expect(await drain(context(due),fake)).toEqual(noWork);expect(fake.calls).toEqual([]);
    noPersonal((await env.DB.prepare('SELECT payload_json FROM events WHERE instr(payload_json,?1)>0').bind(f).all()).results);noPersonal(await item(q.id as string));
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE family_id=?1 AND status='open'").bind(f).first())?.n).toBe(0);
  },120000);
  it('15-minute overlapping lookahead deduplicates and does not send early; late planning still skips',async()=>{
    expect(PLANNING_WINDOW_MS).toBe(15*minute);
    const x=await fixture(),fake=new Fake();
    expect((await plan(x,ms-15*minute)).rows).toEqual([]);
    expect((await plan(x,ms-10*minute)).rows).toHaveLength(1);
    const before=await snapshot();expect((await plan(x,ms-5*minute)).rows).toEqual([]);expect(await snapshot()).toEqual(before);
    expect(await drain(context(ms-1),fake)).toEqual(noWork);expect(fake.calls).toEqual([]);
    expect(await drain(context(),fake)).toEqual({...noWork,sent:1});
    const later=await plan(x,ms+1,'email');expect(later.rows).toEqual([]);expect(later.skipped).toContainEqual(expect.objectContaining({reason:'late',kind:'trial_reminder_24h'}));
  });
  it('commits lease before adapter, records acceptance once and leaves money and other tables unchanged',async()=>{
    const x=await seed(),fake=new Fake(),before=await snapshot();
    const adapter:NotificationAdapter={send:async intent=>{
      expect(Object.isFrozen(intent)).toBe(true);expect(intent).toEqual({id:x.id,family_id:x.f,trial_id:x.t,kind:'trial_reminder_24h',template_key:'trial_reminder_24h',channel:'whatsapp',language:'en',dedupe_key:x.t+':trial_reminder_24h:whatsapp',scheduled_at:base,expires_at:start});
      expect(await item(x.id)).toMatchObject({status:'leased',attempts:1,lease_token:expect.any(String),lease_until:iso(ms+LEASE_MS)});
      return fake.send(intent);
    }};
    expect(await drain(context(),adapter)).toEqual({...noWork,sent:1});
    expect(await item(x.id)).toMatchObject({status:'sent',attempts:1,lease_token:null,lease_until:null,last_error_code:null,external_id:fake.accepted.values().next().value});
    expect((await audit(x.id)).map(a=>a.action).sort()).toEqual(['create','lease','sent']);
    const settled=await snapshot();expect(settled[1]).toEqual(before[1]);expect(settled.slice(3)).toEqual(before.slice(3));
    expect(await drain(context(),fake)).toEqual(noWork);expect(await snapshot()).toEqual(settled);expect(fake.calls).toHaveLength(1);
  });
  it('retryable failure waits for exponential backoff, then succeeds without counting the result twice',async()=>{
    const x=await seed(),fake=new Fake('retryable','retryable','accepted');
    await set('notifications.retry_backoff_base_minutes',3);
    expect(await drain(context(),fake)).toEqual({...noWork,retry:1});
    expect(await item(x.id)).toMatchObject({status:'pending',attempts:1,next_attempt_at:iso(ms+3*minute),last_error_code:'adapter_retryable',lease_token:null,lease_until:null,external_id:null});
    expect(await drain(context(ms+3*minute-1),fake)).toEqual(noWork);
    expect(await drain(context(ms+3*minute),fake)).toEqual({...noWork,retry:1});
    expect(await item(x.id)).toMatchObject({status:'pending',attempts:2,next_attempt_at:iso(ms+9*minute)});
    expect(await drain(context(ms+9*minute-1),fake)).toEqual(noWork);
    expect(await drain(context(ms+9*minute),fake)).toEqual({...noWork,sent:1});
    expect(await item(x.id)).toMatchObject({status:'sent',attempts:3,last_error_code:null});expect(fake.calls).toHaveLength(3);expect(await alerts()).toEqual([]);
    expect([1,2,3,4,5].map(n=>retryDelayMinutes(30,n))).toEqual([30,60,60,60,60]);expect(MAX_BACKOFF_MINUTES).toBe(60);
  });
  it('uses cap in real queue backoff and treats unavailable as retryable',async()=>{
    const x=await seed(),fake=new Fake('unavailable','retryable','retryable');await set('notifications.retry_backoff_base_minutes',60);
    expect(await drain(context(),fake)).toEqual({...noWork,retry:1});
    expect(await item(x.id)).toMatchObject({next_attempt_at:iso(ms+60*minute),last_error_code:'adapter_unavailable'});
    expect(await drain(context(ms+60*minute),fake)).toEqual({...noWork,retry:1});
    expect(await item(x.id)).toMatchObject({next_attempt_at:iso(ms+120*minute),attempts:2});
  });
  it.each(['permanent','max'] as const)('dead letter (%s) creates one atomic staff alert with ID/code only',async mode=>{
    const x=await seed(),fake=new Fake(mode==='permanent'?'permanent':'retryable','retryable');
    await set('notifications.max_send_attempts',2);
    if(mode==='max'){
      expect(await drain(context(),fake)).toEqual({...noWork,retry:1});
      expect(await alerts()).toEqual([]);
    }
    const when=mode==='max'?ms+5*minute:ms,code=mode==='max'?'attempts_exhausted':'adapter_permanent',attempts=mode==='max'?2:1;
    expect(await drain(context(when),fake)).toEqual({...noWork,dead_letter:1});
    expect(await item(x.id)).toMatchObject({status:'dead_letter',attempts,last_error_code:code,lease_token:null,lease_until:null,external_id:null});
    expect(await alerts()).toEqual([expect.objectContaining({scope:'system',type_key:'system_alert',family_id:null,teacher_id:null,subscription_id:null,assignee_id:'role:admin',dedupe_key:'notification_dead_letter:'+x.id,title:'notification_dead_letter:'+x.id+':'+code})]);
    const settled=await snapshot();expect(await drain(context(when),fake)).toEqual(noWork);expect(await snapshot()).toEqual(settled);expect(fake.calls).toHaveLength(attempts);
  });
  it.each(['throw','invalid'] as const)('adapter %s uses a fixed safe error code, not the raw payload',async step=>{
    const x=await seed(),fake=new Fake(step);
    expect(await drain(context(),fake)).toEqual({...noWork,retry:1});
    expect(await item(x.id)).toMatchObject({status:'pending',attempts:1,last_error_code:step==='throw'?'adapter_exception':'adapter_invalid_result'});
    const persisted=JSON.stringify([await item(x.id),await audit(x.id),await alerts()]);
    expect(persisted).not.toMatch(/FAKE_PRIVATE_ERROR|12125550180|fake\.parent|@example/);
  });
  it.each([
    ["UPDATE families SET contact_opt_out=1 WHERE id=?1",'family','opt_out'],
    ["UPDATE trials SET status='rescheduled' WHERE id=?1",'trial','trial_unavailable'],
    ["UPDATE family_contacts SET has_whatsapp=0 WHERE family_id=?1",'family','channel_unavailable'],
    ["UPDATE families SET timezone=NULL WHERE id=?1",'family','timezone_unavailable'],
    ["UPDATE families SET language='ar' WHERE id=?1",'family','language_unavailable'],
    // Match the anonymized family invariant in 0010: marking alone leaves personal fields
    // that make resetFamilies' UPDATE merged_into_id fail, even when it sets the same value.
    ["UPDATE families SET anonymized_at='2026-01-15T14:00:00.000Z',parent_name=NULL,email=NULL,portal_auth_version=portal_auth_version+1,state_city=NULL,notes=NULL,next_step='[REDACTED]',priority_suggested_reason=NULL WHERE id=?1",'family','family_unavailable']
  ])('dispatch cancels ineligible intent: %s',async(sql,target,code)=>{
    const x=await seed(),fake=new Fake();
    try{
      await run(sql,target==='family'?x.f:x.t);
      expect(await drain(context(),fake)).toEqual({...noWork,cancelled:1});
      expect(await item(x.id)).toMatchObject({status:'cancelled',attempts:0,last_error_code:code,lease_token:null,lease_until:null});
      expect(fake.calls).toEqual([]);expect(await alerts()).toEqual([]);
    }finally{
      if(code==='family_unavailable'){
        const guard=await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='families_anonymized_guard'").first<{sql:string}>();
        expect(guard?.sql).toBeTruthy();
        await clean();await resetFamilies();
        expect(await env.DB.prepare('SELECT id FROM families WHERE id=?1').bind(x.f).first()).toBeNull();
        expect(await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='families_anonymized_guard'").first()).toEqual(guard);
      }
    }
  });
  it('quiet hours entered after planning and expiry both cancel before sending',async()=>{
    const x=await seed(),fake=new Fake(),quietAt=Date.parse('2026-01-16T02:00:00.000Z');
    expect(await plan(x,ms,'email')).toMatchObject({rows:[expect.objectContaining({channel:'email'})]});
    expect(await drain(context(quietAt),fake,1)).toEqual({...noWork,cancelled:1});
    const first=(await queue()).find(q=>q.status==='cancelled')!;expect(first.last_error_code).toBe('quiet_hours');
    expect(await drain(context(Date.parse(start)),fake)).toEqual({...noWork,cancelled:1});
    expect((await queue()).find(q=>q.id!==first.id)).toMatchObject({status:'cancelled',last_error_code:'expired'});expect(fake.calls).toEqual([]);
  });
  it('rechecks eligibility after a durable claim and before calling adapter',async()=>{
    const x=await seed(),fake=new Fake(),ctx=context(),commit=ctx.transact;let first=true;
    ctx.transact=async(at,stage)=>{await commit(at,stage);if(first){first=false;await run('UPDATE families SET contact_opt_out=1 WHERE id=?1',x.f);}};
    expect(await drain(ctx,fake)).toEqual({...noWork,cancelled:1});
    expect(await item(x.id)).toMatchObject({status:'cancelled',attempts:1,last_error_code:'opt_out',lease_token:null});expect(fake.calls).toEqual([]);
  });
  it('lease recovery at the exact boundary requeues once; another drain retries with same intent identity',async()=>{
    const x=await seed(),fake=new Fake();await lease(x.id);const before=await snapshot();
    expect(await drain(context(ms+LEASE_MS-1),fake)).toEqual(noWork);expect(await snapshot()).toEqual(before);
    expect(await drain(context(ms+LEASE_MS),fake)).toEqual({...noWork,recovered:1});
    expect(await item(x.id)).toMatchObject({status:'pending',attempts:1,next_attempt_at:iso(ms+LEASE_MS),last_error_code:'lease_expired',lease_token:null,lease_until:null});
    expect(fake.calls).toEqual([]);
    expect(await drain(context(ms+LEASE_MS),fake)).toEqual({...noWork,sent:1});expect(await item(x.id)).toMatchObject({attempts:2,status:'sent'});expect(fake.calls[0]?.id).toBe(x.id);
  });
  it('expired lease at max and pending exhausted by lowered limit dead-letter without adapter calls',async()=>{
    const x=await seed(),fake=new Fake();await plan(x,ms,'email');
    const second=(await queue()).find(q=>q.id!==x.id)!.id as string;
    await lease(x.id,2);await lease(second,2);
    await run("UPDATE notification_queue SET status='pending',lease_token=NULL,lease_until=NULL WHERE id=?1",second);
    await set('notifications.max_send_attempts',2);
    expect(await drain(context(ms+LEASE_MS),fake)).toEqual({...noWork,dead_letter:2});
    expect((await queue()).every(q=>q.status==='dead_letter'&&q.attempts===2&&q.last_error_code==='attempts_exhausted')).toBe(true);
    expect(await alerts()).toHaveLength(2);expect(fake.calls).toEqual([]);
  });
  it('two concurrent drains cannot double claim; a committed lease stays exclusive',async()=>{
    const x=await seed(),fake=new Fake(),entered=gate(),release=gate();
    const adapter:NotificationAdapter={send:async intent=>{entered.release();await release.wait;return fake.send(intent);}};
    const first=drain(context(),adapter);
    try{
      await Promise.race([entered.wait,first.then(()=>{throw new Error('first drain finished before adapter entry');})]);
      expect(await item(x.id)).toMatchObject({status:'leased',attempts:1});
      expect(await drain(context(),fake)).toEqual(noWork);expect(fake.calls).toEqual([]);
    }finally{release.release();}
    expect(await first).toEqual({...noWork,sent:1});expect(fake.calls).toHaveLength(1);expect(await item(x.id)).toMatchObject({status:'sent',attempts:1});
  });
  it('two drains staged from same pending snapshot: loser cannot send or add audit',async()=>{
    const x=await seed(),fake=new Fake(),ready=gate(),release=gate(),ctx=context();
    ctx.transact=async(at,stage)=>{
      const tx=new TxImpl({db:env.DB,module:tasks,actor:'cron:notification_test',now:()=>at,runtimeCommitOnly:true});await stage(tx);ready.release();await release.wait;await tx.commitByRuntime();
    };
    const loser=drain(ctx,fake);
    try{
      await Promise.race([ready.wait,loser.then(()=>{throw new Error('claim was not staged');})]);
      expect(await drain(context(),fake)).toEqual({...noWork,sent:1});
    }finally{release.release();}
    expect(await loser).toEqual({...noWork,lost:1});expect(fake.calls).toHaveLength(1);expect((await audit(x.id)).map(a=>a.action).sort()).toEqual(['create','lease','sent']);
  });
  it('crash-after-acceptance overlap: fake replays reference, stale lease owner cannot finalize',async()=>{
    const x=await seed(),fake=new Fake(),entered=gate(),release=gate();let time=ms;
    const ctx=context();ctx.now=()=>clock(time);
    const slow:NotificationAdapter={send:async intent=>{const accepted=await fake.send(intent);entered.release();await release.wait;return accepted;}};
    const old=drain(ctx,slow);
    try{
      await Promise.race([entered.wait,old.then(()=>{throw new Error('expected outstanding adapter call');})]);
      time=ms+LEASE_MS;
      expect(await drain(ctx,fake)).toEqual({...noWork,recovered:1});
      expect(await drain(ctx,fake)).toEqual({...noWork,sent:1});
      expect(fake.calls).toHaveLength(2);expect(fake.accepted.size).toBe(1);
    }finally{release.release();}
    expect(await old).toEqual({...noWork,lost:1});
    expect(await item(x.id)).toMatchObject({status:'sent',attempts:2,external_id:fake.accepted.values().next().value});
    expect((await audit(x.id)).filter(a=>a.action==='sent')).toHaveLength(1);
  });
  it('bounded drain validates limit and processes at most one of two due intents',async()=>{
    const x=await seed(),fake=new Fake();await plan(x,ms,'email');
    const before=await snapshot();await expect(drain(context(),fake,DELIVERY_BATCH_LIMIT+1)).rejects.toThrow('invalid notification drain limit');
    await expect(drain(context(),fake,0)).rejects.toThrow('invalid notification drain limit');expect(await snapshot()).toEqual(before);
    expect(await drain(context(),fake,1)).toEqual({...noWork,sent:1});expect((await queue()).filter(q=>q.status==='pending')).toHaveLength(1);
    expect(await drain(context(),fake,1)).toEqual({...noWork,sent:1});expect(fake.calls).toHaveLength(2);
  });
});

// Observe real D1 reads at phase boundaries; all writes/races use the actual database and Tx.
type ReadPhase='detail'|'policy'|'expired';
function observeReads(ctx:DrainContext,after:(phase:ReadPhase,count:number)=>Promise<void>){
  const counts:Record<ReadPhase,number>={detail:0,policy:0,expired:0},db=ctx.db;
  ctx.db=new Proxy(db,{get(target,key){
    if(key!=='prepare'){const v=Reflect.get(target,key);return typeof v==='function'?v.bind(target):v;}
    return (sql:string)=>{
      const phase:ReadPhase|null=sql.startsWith('SELECT q.*,')?'detail':sql.startsWith('SELECT key,value_json FROM settings')?'policy':sql.startsWith("SELECT id FROM notification_queue WHERE status='leased'")?'expired':null;
      const stmt=target.prepare(sql);
      if(!phase)return stmt;
      const wrap=(s:D1PreparedStatement):D1PreparedStatement=>new Proxy(s,{get(t,k){
        if(k==='bind')return (...args:unknown[])=>wrap(t.bind(...args));
        const v=Reflect.get(t,k);
        if(k==='first'||k==='all')return async (...args:unknown[])=>{
          const result=await Reflect.apply(v,t,args);await after(phase,++counts[phase]);return result;
        };
        return typeof v==='function'?v.bind(t):v;
      }});
      return wrap(stmt);
    };
  }});
  return counts;
}
const expectAudit=async(id:string,action:string,from:string,to:string,attempts:number,reason:string|null)=>{
  const records=(await audit(id)).filter(a=>a.action===action&&a.before_json!==null&&JSON.parse(a.before_json).status===from&&a.after_json!==null&&JSON.parse(a.after_json).status===to);
  expect(records).toHaveLength(1);expect(JSON.parse(records[0]!.after_json!)).toEqual({status:to,attempts,reason_code:reason});
};
async function pendingWithAttempts(id:string,attempts:number){
  await lease(id,attempts);
  await run("UPDATE notification_queue SET status='pending',lease_token=NULL,lease_until=NULL WHERE id=?1",id);
}
describe('N3 mutation hardening: independent eligibility, lease fences and audit',()=>{
  beforeEach(async()=>{await clean();await resetFamilies();});afterEach(clean);
  it('an independently expired intent cancels even though its booked trial is still future',async()=>{
    const x=await fixture(),id=ulid(),expiry=iso(ms+minute),fake=new Fake();
    // N1 permits an expiry earlier than starts_at. Insert it validly, not by changing immutable intent columns.
    await run("INSERT INTO notification_queue(id,family_id,trial_id,kind,channel,template_key,language,dedupe_key,scheduled_at,expires_at,next_attempt_at,created_at,updated_at) VALUES(?1,?2,?3,'trial_reminder_24h','whatsapp','trial_reminder_24h','en',?4,?5,?6,?5,?5,?5)",id,x.f,x.t,x.t+':trial_reminder_24h:whatsapp',base,expiry);
    expect(await item(id)).toMatchObject({status:'pending',attempts:0,expires_at:expiry});
    expect(await env.DB.prepare('SELECT status,starts_at FROM trials WHERE id=?1').bind(x.t).first()).toEqual({status:'booked',starts_at:start});
    expect(start>expiry).toBe(true);expect(await drain(context(ms+minute),fake)).toEqual({...noWork,cancelled:1});
    expect(await item(id)).toMatchObject({status:'cancelled',attempts:0,last_error_code:'expired'});expect(fake.calls).toEqual([]);
    await expectAudit(id,'cancelled','pending','cancelled',0,'expired');
  });
  it('equal quiet-hour endpoints are individually valid registry values but fail closed at dispatch',async()=>{
    const x=await seed(),fake=new Fake();await set('notifications.quiet_hours_start',8);await set('notifications.quiet_hours_end',8);
    expect(await drain(context(),fake)).toEqual({...noWork,cancelled:1});
    expect(await item(x.id)).toMatchObject({status:'cancelled',attempts:0,last_error_code:'invalid_quiet_hours'});expect(fake.calls).toEqual([]);
    await expectAudit(x.id,'cancelled','pending','cancelled',0,'invalid_quiet_hours');
  });
  it('third and fourth failed attempts use uncapped exponential 12 and 24 minute delays for base 3',async()=>{
    const x=await seed(),fake=new Fake('retryable','retryable','retryable','retryable','accepted');await set('notifications.retry_backoff_base_minutes',3);
    const delays=[3,6,12,24];let now=ms;
    for(const [index,delay] of delays.entries()){
      expect(await drain(context(now),fake)).toEqual({...noWork,retry:1});
      now+=delay*minute;expect(await item(x.id)).toMatchObject({status:'pending',attempts:index+1,next_attempt_at:iso(now)});
      expect(await drain(context(now-1),fake)).toEqual(noWork);expect(fake.calls).toHaveLength(index+1);
    }
    expect(await drain(context(now),fake)).toEqual({...noWork,sent:1});expect(await item(x.id)).toMatchObject({status:'sent',attempts:5});
    expect(fake.calls).toHaveLength(5);expect(await alerts()).toEqual([]);
    const actions=(await audit(x.id)).map(a=>a.action);
    expect(actions.filter(a=>a==='lease')).toHaveLength(5);expect(actions.filter(a=>a==='requeue')).toHaveLength(4);expect(actions.filter(a=>a==='sent')).toHaveLength(1);
    expect(actions).toHaveLength(11);
  });
  it('first lease reload detects a stolen token and stops before reading fresh settings',async()=>{
    const x=await seed(),fake=new Fake(),ctx=context(),commit=ctx.transact,stolen=ulid();let changed=false;
    const reads=observeReads(ctx,async()=>{});
    ctx.transact=async(at,stage)=>{await commit(at,stage);if(!changed){changed=true;await run('UPDATE notification_queue SET lease_token=?2 WHERE id=?1',x.id,stolen);}};
    expect(await drain(ctx,fake)).toEqual({...noWork,lost:1});expect(fake.calls).toEqual([]);
    expect(reads).toEqual({detail:2,policy:1,expired:1});
    expect(await item(x.id)).toMatchObject({status:'leased',attempts:1,lease_token:stolen,external_id:null});
    expect((await audit(x.id)).map(a=>a.action).sort()).toEqual(['create','lease']);
  });
  it('second lease fence detects expiry during the fresh settings read and avoids final reload',async()=>{
    const x=await seed(),fake=new Fake(),ctx=context();let now=ms;ctx.now=()=>clock(now);
    const reads=observeReads(ctx,async(phase,count)=>{if(phase==='policy'&&count===2)now=ms+LEASE_MS;});
    expect(await drain(ctx,fake)).toEqual({...noWork,lost:1});expect(fake.calls).toEqual([]);
    expect(reads).toEqual({detail:2,policy:2,expired:1});
    expect(await item(x.id)).toMatchObject({status:'leased',attempts:1,lease_until:iso(now),external_id:null});
    expect((await audit(x.id)).map(a=>a.action).sort()).toEqual(['create','lease']);
  });
  it('final lease reload detects a different owner after settings read, even when earlier snapshot is live',async()=>{
    const x=await seed(),fake=new Fake(),ctx=context(),stolen=ulid();
    const reads=observeReads(ctx,async(phase,count)=>{if(phase==='policy'&&count===2)await run('UPDATE notification_queue SET lease_token=?2 WHERE id=?1',x.id,stolen);});
    expect(await drain(ctx,fake)).toEqual({...noWork,lost:1});expect(fake.calls).toEqual([]);
    expect(reads).toEqual({detail:3,policy:2,expired:1});
    expect(await item(x.id)).toMatchObject({status:'leased',attempts:1,lease_token:stolen,external_id:null});
    expect((await audit(x.id)).map(a=>a.action).sort()).toEqual(['create','lease']);
  });
  it('a lower attempt limit after durable claim dead-letters without calling adapter',async()=>{
    const x=await seed(),fake=new Fake(),ctx=context(),commit=ctx.transact;await pendingWithAttempts(x.id,2);let changed=false;
    ctx.transact=async(at,stage)=>{await commit(at,stage);if(!changed){changed=true;await set('notifications.max_send_attempts',2);}};
    expect(await drain(ctx,fake)).toEqual({...noWork,dead_letter:1});expect(fake.calls).toEqual([]);
    expect(await item(x.id)).toMatchObject({status:'dead_letter',attempts:3,last_error_code:'attempts_exhausted',lease_token:null});
    expect(await alerts()).toHaveLength(1);await expectAudit(x.id,'lease','pending','leased',3,null);await expectAudit(x.id,'dead_letter','leased','dead_letter',3,'attempts_exhausted');
  });
  it('accepted while family opts out during adapter call: cancels with acceptance_unrecorded, never marks sent',async()=>{
    const x=await seed(),fake=new Fake(),adapter:NotificationAdapter={send:async intent=>{
      const result=await fake.send(intent);await run('UPDATE families SET contact_opt_out=1 WHERE id=?1',x.f);return result;
    }};
    expect(await drain(context(),adapter)).toEqual({...noWork,cancelled:1});expect(fake.calls).toHaveLength(1);expect(fake.accepted.size).toBe(1);
    expect(await item(x.id)).toMatchObject({status:'cancelled',attempts:1,last_error_code:'acceptance_unrecorded',external_id:null,lease_token:null});
    await expectAudit(x.id,'cancelled','leased','cancelled',1,'acceptance_unrecorded');
    const settled=await snapshot();expect(await drain(context(),adapter)).toEqual(noWork);expect(await snapshot()).toEqual(settled);expect(fake.calls).toHaveLength(1);
  });
  it('retryable failure after trial is rescheduled during adapter call cancels instead of requeueing',async()=>{
    const x=await seed(),fake=new Fake('retryable'),adapter:NotificationAdapter={send:async intent=>{
      const result=await fake.send(intent);await run("UPDATE trials SET status='rescheduled' WHERE id=?1",x.t);return result;
    }};
    expect(await drain(context(),adapter)).toEqual({...noWork,cancelled:1});expect(fake.calls).toHaveLength(1);
    expect(await item(x.id)).toMatchObject({status:'cancelled',attempts:1,last_error_code:'trial_unavailable',next_attempt_at:base,lease_token:null});
    await expectAudit(x.id,'cancelled','leased','cancelled',1,'trial_unavailable');
    expect((await audit(x.id)).map(a=>a.action).sort()).toEqual(['cancelled','create','lease']);expect(await alerts()).toEqual([]);
  });
  it('pins exact audit actions and before/after status facts for retry then sent',async()=>{
    const x=await seed(),fake=new Fake('retryable','accepted');
    expect(await drain(context(),fake)).toEqual({...noWork,retry:1});await expectAudit(x.id,'lease','pending','leased',1,null);await expectAudit(x.id,'requeue','leased','pending',1,'adapter_retryable');
    expect(await drain(context(ms+5*minute),fake)).toEqual({...noWork,sent:1});await expectAudit(x.id,'sent','leased','sent',2,null);
    expect((await audit(x.id)).map(a=>a.action).sort()).toEqual(['create','lease','lease','requeue','sent']);
  });
  it('expired candidate re-leased by another worker before recovery read is not recovered',async()=>{
    const x=await seed(),fake=new Fake(),ctx=context(ms+LEASE_MS),newToken=ulid(),until=iso(ms+2*LEASE_MS);await lease(x.id);
    let settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    const reads=observeReads(ctx,async(phase,count)=>{
      if(phase==='expired'&&count===1){
        // Another owner has recovered and claimed this row after the expired SELECT snapshot.
        await run("UPDATE notification_queue SET status='pending',lease_token=NULL,lease_until=NULL WHERE id=?1",x.id);
        await run("UPDATE notification_queue SET status='leased',attempts=2,lease_token=?2,lease_until=?3 WHERE id=?1",x.id,newToken,until);
        settled=await snapshot();
      }
    });
    expect(await drain(ctx,fake)).toEqual({...noWork,lost:1});expect(reads.expired).toBe(1);expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
    expect(await item(x.id)).toMatchObject({status:'leased',attempts:2,lease_token:newToken,lease_until:until});expect(fake.calls).toEqual([]);
  });
  it.each(['deleted','family','shortened'] as const)('cancels on changed trial facts after a valid insert: %s',async change=>{
    const x=await seed(),fake=new Fake();
    if(change==='deleted')await run('UPDATE trials SET deleted_at=?2 WHERE id=?1',x.t,base);
    else if(change==='family'){
      const other=(await createCard('+12125550181')).family.id;
      // Models the trial-side move before the queue-side handler; queue family stays open.
      await run('UPDATE trials SET family_id=?2 WHERE id=?1',x.t,other);
      expect(await item(x.id)).toMatchObject({family_id:x.f});
    }else await run('UPDATE trials SET starts_at=?2 WHERE id=?1',x.t,iso(Date.parse(start)-minute));
    expect(await drain(context(),fake)).toEqual({...noWork,cancelled:1});expect(fake.calls).toEqual([]);
    expect(await item(x.id)).toMatchObject({status:'cancelled',attempts:0,last_error_code:'trial_unavailable'});
    await expectAudit(x.id,'cancelled','pending','cancelled',0,'trial_unavailable');
  });
});

describe('N3 dead-letter alert guards: uniqueness alone does not preserve conflict/replay semantics',()=>{
  beforeEach(async()=>{await clean();await resetFamilies();});afterEach(clean);
  const existingAlert=async(id:string)=>{
    const key='notification_dead_letter:'+id;
    await run("INSERT INTO tasks(id,scope,type_key,title,due_at,assignee_id,status,dedupe_key,created_at,created_by,updated_at) VALUES(?1,'system','system_alert',?2,?3,'role:admin','open',?2,?3,'cron:notification_test',?3)",ulid(),key,base);
  };
  it('an existing alert is preserved while dead-letter transition succeeds',async()=>{
    const x=await seed(),fake=new Fake('permanent');await existingAlert(x.id);const before=await alerts();
    expect(await drain(context(),fake)).toEqual({...noWork,dead_letter:1});
    expect(await alerts()).toEqual(before);expect(await item(x.id)).toMatchObject({status:'dead_letter',last_error_code:'adapter_permanent'});
    await expectAudit(x.id,'dead_letter','leased','dead_letter',1,'adapter_permanent');
  });
  it('concurrent alert insertion after the pre-check causes a controlled lost claim, not a raw UNIQUE error',async()=>{
    const x=await seed(),fake=new Fake('permanent'),ctx=context();let commits=0;
    let settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    ctx.transact=async(at,stage)=>{
      const tx=new TxImpl({db:env.DB,module:tasks,actor:'cron:notification_test',now:()=>at,runtimeCommitOnly:true});
      await stage(tx);
      if(++commits===2){expect(tx.pending).toBe(2);await existingAlert(x.id);settled=await snapshot();}
      await tx.commitByRuntime();
    };
    expect(await drain(ctx,fake)).toEqual({...noWork,lost:1});
    expect(commits).toBe(2);expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
    expect(await item(x.id)).toMatchObject({status:'leased',attempts:1});expect(await alerts()).toHaveLength(1);
    expect(fake.calls).toHaveLength(1);expect((await audit(x.id)).map(a=>a.action).sort()).toEqual(['create','lease']);
  });
});

// Independent Intl oracle for unambiguous Cairo wall hours; no production time helper or fixed offset.
const cairoFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function cairoWall(at:number){
  const parts=cairoFormat.formatToParts(new Date(at)),get=(key:string)=>parts.find(p=>p.type===key)!.value;
  return get('year')+'-'+get('month')+'-'+get('day')+'T'+get('hour')+':'+get('minute');
}
function cairoInstant(day:string,hour:string){
  const wall=day+'T'+hour,guess=Date.parse(wall+':00Z');
  const matches=Array.from({length:25},(_,i)=>guess+(i-12)*60*minute).filter(at=>cairoWall(at)===wall);
  expect(matches).toHaveLength(1);return matches[0]!;
}
const transitions=[
  {day:'2026-04-24',previous:'2026-04-23',nominal24:'18:00',nominal20:'22:00'},
  {day:'2026-10-30',previous:'2026-10-29',nominal24:'20:00',nominal20:'23:00'},
] as const;

describe('Part 612 stored reminder instants across Cairo DST',()=>{
  beforeEach(async()=>{await clean();await resetFamilies();});afterEach(clean);

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it.each(transitions)('$day 19:00: both leads use elapsed hours and delivery waits for the stored instant',async({day,previous,nominal24})=>{
    const start=cairoInstant(day,'19:00'),x=await fixture(iso(start)),fake=new Fake();
    await run("UPDATE families SET timezone='Africa/Cairo' WHERE id=?1",x.f);
    expect(cairoWall(start-24*60*minute)).toBe(previous+'T'+nominal24);
    expect(cairoWall(start-60*minute)).toBe(day+'T18:00');
    for(const [lead,kind] of [[24,'trial_reminder_24h'],[1,'trial_reminder_1h']] as const){
      const due=start-lead*60*minute,planned=await plan(x,due-10*minute);
      expect(planned.rows).toHaveLength(1);
      expect(planned.rows[0]).toMatchObject({kind,scheduled_at:iso(due),next_attempt_at:iso(due),expires_at:iso(start)});
      const q=(await queue()).find(r=>r.kind===kind)!;
      expect(q).toMatchObject({status:'pending',scheduled_at:iso(due),next_attempt_at:iso(due),expires_at:iso(start)});
      const calls=fake.calls.length;
      expect(await drain(context(due-1),fake)).toEqual(noWork);expect(fake.calls).toHaveLength(calls);
      expect(await drain(context(due),fake)).toEqual({...noWork,sent:1});
      expect(fake.calls).toHaveLength(calls+1);expect(fake.calls[calls]).toMatchObject({kind,scheduled_at:iso(due),expires_at:iso(start)});
    }
    expect((await queue()).every(r=>r.status==='sent')).toBe(true);
  });

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it.each(transitions)('$day: quiet window crosses the offset change and ends at that morning’s actual 08:00',async({day,previous,nominal20})=>{
    const start=cairoInstant(day,'19:00'),nominal=start-20*60*minute,end=cairoInstant(day,'08:00'),x=await fixture(iso(start)),fake=new Fake();
    await run("UPDATE families SET timezone='Africa/Cairo' WHERE id=?1",x.f);
    await set('notifications.trial_reminder_24h_lead_hours',20);
    expect(cairoWall(nominal)).toBe(previous+'T'+nominal20);
    expect(end).toBeGreaterThan(nominal);expect(end).toBeLessThan(start);
    expect((await plan(x,nominal)).rows).toEqual([]);
    const planned=await plan(x,end-10*minute);
    expect(planned.rows).toHaveLength(1);
    expect(planned.rows[0]).toMatchObject({kind:'trial_reminder_24h',scheduled_at:iso(end),next_attempt_at:iso(end),expires_at:iso(start)});
    expect((await queue())[0]).toMatchObject({scheduled_at:iso(end),next_attempt_at:iso(end),expires_at:iso(start)});
    expect(await drain(context(end-1),fake)).toEqual(noWork);expect(fake.calls).toEqual([]);
    expect(await drain(context(end),fake)).toEqual({...noWork,sent:1});
    expect(fake.calls).toHaveLength(1);expect(fake.calls[0]).toMatchObject({scheduled_at:iso(end),expires_at:iso(start)});
  });

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Second day AFTER the transition date (+2 calendar days), not a new calendar-day lead policy.
  it.each([
    {day:'2026-04-26',next:'2026-04-27',utc:'2026-04-26T15:00:00.000Z',lead:24,kind:'trial_reminder_24h'},
    {day:'2026-04-26',next:'2026-04-27',utc:'2026-04-26T15:00:00.000Z',lead:1,kind:'trial_reminder_1h'},
    {day:'2026-11-01',next:'2026-11-02',utc:'2026-11-01T16:00:00.000Z',lead:24,kind:'trial_reminder_24h'},
    {day:'2026-11-01',next:'2026-11-02',utc:'2026-11-01T16:00:00.000Z',lead:1,kind:'trial_reminder_1h'},
  ] as const)('$day: $kind retains Cairo 18:00 two days after DST change',async({day,next,utc,lead,kind})=>{
    const due=cairoInstant(day,'18:00'),trialStart=cairoInstant(lead===24?next:day,lead===24?'18:00':'19:00');
    expect(iso(due)).toBe(utc);expect(trialStart-due).toBe(lead*60*minute);
    const x=await fixture(iso(trialStart)),fake=new Fake();
    await run("UPDATE families SET timezone='Africa/Cairo' WHERE id=?1",x.f);
    const expected={kind,scheduled_at:utc,next_attempt_at:utc,expires_at:iso(trialStart)};
    const planned=await plan(x,due-10*minute);
    expect(planned.rows).toHaveLength(1);expect(planned.rows[0]).toMatchObject(expected);
    const pending=await queue();expect(pending).toHaveLength(1);expect(pending[0]).toMatchObject({...expected,status:'pending'});
    expect(cairoWall(Date.parse(String(pending[0]!.scheduled_at)))).toBe(day+'T18:00');
    expect(await drain(context(due-1),fake)).toEqual(noWork);expect(fake.calls).toEqual([]);
    expect(await drain(context(due),fake)).toEqual({...noWork,sent:1});
    expect(fake.calls).toHaveLength(1);expect(fake.calls[0]).toMatchObject({kind,scheduled_at:utc,expires_at:iso(trialStart)});
    expect(cairoWall(Date.parse(fake.calls[0]!.scheduled_at))).toBe(day+'T18:00');
    expect(await item(String(pending[0]!.id))).toMatchObject({status:'sent',scheduled_at:utc,expires_at:iso(trialStart)});
    expect(await drain(context(due),fake)).toEqual(noWork);expect(fake.calls).toHaveLength(1);
  });

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it.each(['enqueue','dispatch','after-claim'] as const)('later start under same trial ID invalidates an old stored instant at %s',async phase=>{
    const x=await seed(),fake=new Fake(),ctx=context(),moved=iso(Date.parse(start)+60*minute);
    const change=()=>run('UPDATE trials SET starts_at=?2 WHERE id=?1',x.t,moved);
    if(phase==='after-claim'){
      const commit=ctx.transact;let first=true;
      ctx.transact=async(at,stage)=>{await commit(at,stage);if(first){first=false;await change();}};
    }else await change();
    if(phase==='enqueue'){
      const result=await plan(x);expect(result.cancelled).toBe(1);expect(result.rows).toEqual([]);
      expect(await drain(ctx,fake)).toEqual(noWork);
    }else expect(await drain(ctx,fake)).toEqual({...noWork,cancelled:1});
    expect(await env.DB.prepare('SELECT status,starts_at FROM trials WHERE id=?1').bind(x.t).first()).toEqual({status:'booked',starts_at:moved});
    expect(await item(x.id)).toMatchObject({status:'cancelled',scheduled_at:base,expires_at:start,lease_token:null,lease_until:null,attempts:phase==='after-claim'?1:0,...(phase==='enqueue'?{}:{last_error_code:'trial_unavailable'})});
    expect(fake.calls).toEqual([]);expect(await queue()).toHaveLength(1);
    expect((await plan(x)).cancelled).toBe(0);expect(await drain(ctx,fake)).toEqual(noWork);
  });
});

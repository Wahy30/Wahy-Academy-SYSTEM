// N3: fixed-clock fake-only delivery, real D1/Tasks transactions. No provider/network.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { drain, DELIVERY_BATCH_LIMIT, LEASE_MS, MAX_BACKOFF_MINUTES, retryDelayMinutes, type DeliveryIntent, type DeliveryResult, type DrainContext, type NotificationAdapter } from '../src/modules/tasks/notification-delivery';
import { PLANNING_WINDOW_MS, REMINDER_SETTING_KEYS } from '../src/modules/tasks/notification-planner';
import { stageTrialReminderBatch } from '../src/modules/tasks/notification-enqueue';
import { def as tasks } from '../src/modules/tasks/module';
import { TxImpl } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
import { createCard, resetFamilies } from './support/families-harness';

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
    ["UPDATE families SET anonymized_at='2026-01-15T14:00:00.000Z',parent_name=NULL,email=NULL,state_city=NULL,notes=NULL,next_step='[REDACTED]',priority_suggested_reason=NULL WHERE id=?1",'family','family_unavailable']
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

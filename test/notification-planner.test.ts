// N2: fixed-clock pure planner and real D1 staging; fictional data only, no network.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { configDefinition } from '../src/config/registry';
import { planTrialReminders, PLANNING_WINDOW_MS, REMINDER_SETTING_KEYS, type ReminderFamily, type ReminderSettings, type ReminderTrial } from '../src/modules/tasks/notification-planner';
import { stageTrialReminderBatch, REMINDER_BATCH_LIMIT } from '../src/modules/tasks/notification-enqueue';
import { def as tasks } from '../src/modules/tasks/module';
import { TxImpl } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
import { createCard, resetFamilies } from './support/families-harness';
import { STALE_WRITE_MESSAGE as STALE } from '../src/shared/messages'; // الرسالة بقت عربي (7 ديسمبر 2026)

const defaults:ReminderSettings={'notifications.trial_reminder_24h_lead_hours':24,'notifications.trial_reminder_1h_lead_hours':1,'notifications.quiet_hours_start':21,'notifications.quiet_hours_end':8};
const H=3600000,base='2026-01-15T14:00:00.000Z',clock=new Date(base);
const iso=(ms:number)=>new Date(ms).toISOString();
const trial=(over:Partial<ReminderTrial>={}):ReminderTrial=>({id:'fake_trial',family_id:'fake_family',starts_at:iso(clock.getTime()+24*H),status:'booked',deleted_at:null,rescheduled_from_id:null,previous_starts_at:null,...over});
const family=(over:Partial<ReminderFamily>={}):ReminderFamily=>({id:'fake_family',contact_opt_out:0,deleted_at:null,merged_into_id:null,anonymized_at:null,timezone:'Africa/Cairo',language:'ar',channels:['whatsapp'],...over});
const plan=(t=trial(),f=family(),now=clock,settings=defaults,keys:readonly string[]=[])=>planTrialReminders([t],[f],now,settings,keys);
const row24=(r:ReturnType<typeof plan>)=>r.rows.find(x=>x.kind==='trial_reminder_24h');
const skip=(r:ReturnType<typeof plan>,reason:string,kind?:string)=>expect(r.skipped).toContainEqual(expect.objectContaining({reason,...(kind?{kind}:{})}));
describe('N2 pure fixed-clock reminder planning',()=>{
  it('uses registered defaults, produces deterministic utility intents and distinct channel keys without mutating inputs',()=>{
    for(const key of REMINDER_SETTING_KEYS)expect(defaults[key]).toBe(configDefinition(key).default);
    const t=Object.freeze(trial()),f=Object.freeze(family({channels:Object.freeze(['whatsapp','email','whatsapp'] as const)})),settings=Object.freeze({...defaults});
    const first=plan(t,f,clock,settings),second=plan(t,f,clock,settings);
    expect(first).toEqual(second);expect(first.rows).toHaveLength(2);
    expect(first.rows).toEqual(['whatsapp','email'].map(channel=>({family_id:t.family_id,trial_id:t.id,kind:'trial_reminder_24h',channel,template_key:'trial_reminder_24h',language:'ar',dedupe_key:t.id+':trial_reminder_24h:'+channel,scheduled_at:base,expires_at:t.starts_at,status:'pending',attempts:0,next_attempt_at:base})));
    expect(plan(t,f,clock,settings,first.rows.map(x=>x.dedupe_key)).rows).toEqual([]);
    expect(planTrialReminders([t,t],[f],clock,settings).rows).toEqual(first.rows);
    const near=plan(t,f,new Date(Date.parse(t.starts_at)-H),settings);expect(near.rows).toHaveLength(2);
    expect(near.rows.every(r=>r.kind==='trial_reminder_1h'&&r.template_key===r.kind)).toBe(true);skip(near,'late','trial_reminder_24h');
    expect(JSON.stringify(first)).not.toMatch(/phone_e164|email_address|message_body|marketing/);
  });
  it('uses a half-open five-minute lookahead with no late catch-up',()=>{
    const t=trial(),due=Date.parse(base);
    expect(plan(t,family(),new Date(due-PLANNING_WINDOW_MS)).rows).toEqual([]);
    expect(row24(plan(t,family(),new Date(due-PLANNING_WINDOW_MS+1)))?.scheduled_at).toBe(base);
    expect(row24(plan(t,family(),new Date(due)))?.scheduled_at).toBe(base);
    const late=plan(t,family(),new Date(due+1));expect(late.rows).toEqual([]);skip(late,'late','trial_reminder_24h');
    const twoHours=plan(t,family(),new Date(Date.parse(t.starts_at)-2*H));expect(twoHours.rows).toEqual([]);skip(twoHours,'late','trial_reminder_24h');
  });
  it('honours changed lead times from settings',()=>{
    const s={...defaults,'notifications.trial_reminder_24h_lead_hours':3,'notifications.trial_reminder_1h_lead_hours':2};
    const t=trial({starts_at:iso(clock.getTime()+3*H)});
    expect(row24(plan(t,family(),clock,s))?.scheduled_at).toBe(base);
    expect(plan(t,family(),new Date(clock.getTime()+H),s).rows.map(r=>r.kind)).toEqual(['trial_reminder_1h']);
  });
  it.each([
    ['Africa/Cairo','2026-01-15T19:00:00.000Z','2026-01-16T06:00:00.000Z'],
    ['America/New_York','2026-01-16T02:00:00.000Z','2026-01-16T13:00:00.000Z'],
    ['America/New_York','2026-03-08T03:00:00.000Z','2026-03-08T12:00:00.000Z'],
    ['America/New_York','2026-11-01T02:00:00.000Z','2026-11-01T13:00:00.000Z'],
    ['Africa/Cairo','2026-04-23T20:00:00.000Z','2026-04-24T05:00:00.000Z'],
    ['Africa/Cairo','2026-10-29T19:00:00.000Z','2026-10-30T06:00:00.000Z'],
  ])('shifts %s quiet time %s to its local 08:00 (%s), including DST changes',(timezone,nominal,end)=>{
    const t=trial({starts_at:iso(Date.parse(nominal)+24*H)}),f=family({timezone,language:'en'});
    expect(row24(plan(t,f,new Date(nominal)))).toBeUndefined();
    const r=plan(t,f,new Date(end));expect(row24(r)).toMatchObject({scheduled_at:end,next_attempt_at:end,language:'en',expires_at:t.starts_at});
    expect(row24(plan(t,f,new Date(Date.parse(end)+1)))).toBeUndefined();skip(plan(t,f,new Date(Date.parse(end)+1)),'late','trial_reminder_24h');
  });
  it('quiet hours include start, exclude end, handle daytime intervals and skip shifts at/after start',()=>{
    const f=family(),night='2026-01-15T19:00:00.000Z',end='2026-01-16T06:00:00.000Z';
    const t=trial({starts_at:iso(Date.parse(night)+24*H)});expect(row24(plan(t,f,new Date(night)))).toBeUndefined();expect(row24(plan(t,f,new Date(end)))?.scheduled_at).toBe(end);
    expect(row24(plan(trial({starts_at:iso(Date.parse(end)+24*H)}),f,new Date(end)))?.scheduled_at).toBe(end);
    const daySettings={...defaults,'notifications.quiet_hours_start':8,'notifications.quiet_hours_end':10},dayDue='2026-01-15T07:00:00.000Z',dayEnd='2026-01-15T08:00:00.000Z';
    expect(row24(plan(trial({starts_at:iso(Date.parse(dayDue)+24*H)}),f,new Date(dayEnd),daySettings))?.scheduled_at).toBe(dayEnd);
    for(const start of [Date.parse(end)-1,Date.parse(end)]){
      const r=plan(trial({starts_at:iso(start)}),f,new Date(start-H));expect(r.rows).toEqual([]);skip(r,'quiet_hours_after_trial','trial_reminder_1h');
    }
  });
  it.each([
    [{contact_opt_out:1},'opt_out'],[{deleted_at:base},'family_unavailable'],[{anonymized_at:base},'family_unavailable'],[{merged_into_id:'other'},'family_unavailable'],
    [{timezone:null},'missing_timezone'],[{timezone:'invalid/zone'},'missing_timezone'],[{language:null},'unsupported_language'],[{language:'fr'},'unsupported_language'],[{channels:[]},'no_channel'],
  ] as [Partial<ReminderFamily>,string][])('fails closed on ineligible family input %j (%s)',(over,reason)=>{
    const r=plan(trial(),family(over));expect(r.rows).toEqual([]);skip(r,reason);
  });
  it.each([
    [{status:'cancelled'},'trial_unavailable'],[{status:'rescheduled'},'trial_unavailable'],[{status:'no_show'},'trial_unavailable'],[{deleted_at:base},'trial_unavailable'],
    [{starts_at:base},'trial_expired'],[{starts_at:iso(clock.getTime()-1)},'trial_expired'],[{starts_at:'bad'},'trial_unavailable'],
    [{rescheduled_from_id:'old',previous_starts_at:null},'unknown_predecessor'],[{rescheduled_from_id:'old',previous_starts_at:trial().starts_at},'same_start_rebook'],
  ] as [Partial<ReminderTrial>,string][])('skips ineligible trial %j (%s)',(over,reason)=>{
    const r=plan(trial(over));expect(r.rows).toEqual([]);skip(r,reason);
  });
  it('changed-start replacement has its own dedupe key; same-start replacement never creates a new intent',()=>{
    const original=trial(),oldKey=original.id+':trial_reminder_24h:whatsapp',t=trial({id:'new_trial',rescheduled_from_id:original.id,previous_starts_at:iso(Date.parse(original.starts_at)-H)});
    expect(row24(plan(t,family(),clock,defaults,[oldKey]))?.dedupe_key).toBe('new_trial:trial_reminder_24h:whatsapp');
    expect(plan({...t,previous_starts_at:t.starts_at}).rows).toEqual([]);
  });
  it('invalid cross-key or numeric settings fail closed; no fallback policy invented',()=>{
    for(const s of [{...defaults,'notifications.quiet_hours_end':21},{...defaults,'notifications.quiet_hours_start':24},{...defaults,'notifications.trial_reminder_24h_lead_hours':1},{...defaults,'notifications.trial_reminder_1h_lead_hours':0}]){
      const r=plan(trial(),family(),clock,s);expect(r.rows).toEqual([]);skip(r,'invalid_settings');
    }
    expect(()=>plan(trial(),family(),new Date(NaN))).toThrow('invalid reminder clock');
  });
});
const table='notification_queue';
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t=table)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const snapshot=async()=>Promise.all([rows(),rows('audit_log'),rows('tasks'),rows('payments'),rows('payment_requests'),rows('invoices'),rows('subscriptions')]);
const get=async(id:string)=>env.DB.prepare('SELECT * FROM notification_queue WHERE trial_id=?1').bind(id).first<Record<string,unknown>>();
async function clean(){
  const guard=await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='notification_queue_no_delete'").first<{sql:string}>();
  if(!guard?.sql)throw new Error('missing queue delete guard');
  await env.DB.batch([env.DB.prepare('DROP TRIGGER notification_queue_no_delete'),env.DB.prepare('DELETE FROM notification_queue'),env.DB.prepare(guard.sql),env.DB.prepare('DELETE FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(REMINDER_SETTING_KEYS))]);
  expect(await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='notification_queue_no_delete'").first()).toEqual(guard);
}
async function fixture(start=trial().starts_at){
  const f=(await createCard('+12125550180')).family.id,c=ulid(),teacher=ulid(),t=ulid();
  await env.DB.batch([
    env.DB.prepare("UPDATE families SET language='en',timezone='America/New_York' WHERE id=?1").bind(f),
    env.DB.prepare('UPDATE family_contacts SET has_whatsapp=1 WHERE family_id=?1').bind(f),
    env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)").bind(teacher,base),
    env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)").bind(c,f,base),
    env.DB.prepare("INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?6,?6)").bind(t,c,f,teacher,start,base),
  ]);return {f,c,teacher,t};
}
const context=(now=clock)=>{const tx=new TxImpl({db:env.DB,module:tasks,actor:'cron:notification_test',now:()=>now,runtimeCommitOnly:true});return {env,now,tx};};
async function stage(ids:readonly string[],now=clock,channel:'whatsapp'|'email'='whatsapp'){
  const ctx=context(now),result=await stageTrialReminderBatch(ctx,ids,channel);await ctx.tx.commitByRuntime();return result;
}
async function rebook(x:Awaited<ReturnType<typeof fixture>>,start:string){
  const t=ulid();await env.DB.batch([
    env.DB.prepare("UPDATE trials SET status='rescheduled',updated_at=?2 WHERE id=?1").bind(x.t,base),
    env.DB.prepare("INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,rescheduled_from_id,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?6,?7,?7)").bind(t,x.c,x.f,x.teacher,start,x.t,base),
  ]);return t;
}
describe('N2 real D1 staging and cancellation (hook not wired)',()=>{
  beforeEach(async()=>{await clean();await resetFamilies();});afterEach(clean);
  it('stages one utility intent for a fictional +1 contact and repeats without writes or audit',async()=>{
    const x=await fixture(),ctx=context(),before=await snapshot(),r=await stageTrialReminderBatch(ctx,[x.t,x.t],'whatsapp');
    expect(r.rows).toHaveLength(1);expect(ctx.tx.pending).toBe(1);expect(await snapshot()).toEqual(before);
    await ctx.tx.commitByRuntime();expect(await get(x.t)).toMatchObject({family_id:x.f,trial_id:x.t,kind:'trial_reminder_24h',channel:'whatsapp',language:'en',template_key:'trial_reminder_24h',status:'pending',attempts:0,scheduled_at:base,expires_at:trial().starts_at,next_attempt_at:base,created_at:base,updated_at:base,created_by:'cron:notification_test',lease_token:null,lease_until:null,external_id:null,last_error_code:null});
    const settled=await snapshot(),second=await stage([x.t]);expect(second.rows).toEqual([]);skip(second,'duplicate','trial_reminder_24h');expect(await snapshot()).toEqual(settled);
    expect(settled.slice(2)).toEqual(before.slice(2));expect(settled[1]).toHaveLength(before[1]!.length+1);
    const near=new Date(Date.parse(trial().starts_at)-H),later=await stage([x.t],near);
    expect(later.rows.map(r=>r.template_key)).toEqual(['trial_reminder_1h']);expect((await rows()).map(r=>r.kind).sort()).toEqual(['trial_reminder_1h','trial_reminder_24h']);
    expect(JSON.stringify(await rows())).not.toContain('+12125550180');
    const email=await stage([x.t],near,'email');expect(email.rows.map(r=>r.channel)).toEqual(['email']);expect(await rows()).toHaveLength(3);
  });
  it('reads live registry timings, requires known channel eligibility, and skips opted-out families',async()=>{
    const x=await fixture(iso(clock.getTime()+3*H));
    await run("INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,'notifications.trial_reminder_24h_lead_hours','3',?2,?2)",ulid(),base);
    await run('UPDATE family_contacts SET has_whatsapp=NULL WHERE family_id=?1',x.f);
    const absent=await stage([x.t]);expect(absent.rows).toEqual([]);skip(absent,'no_channel');
    await run('UPDATE family_contacts SET has_whatsapp=1 WHERE family_id=?1',x.f);
    await run('UPDATE families SET contact_opt_out=1 WHERE id=?1',x.f);
    const opted=await stage([x.t]);expect(opted.rows).toEqual([]);skip(opted,'opt_out');
    await run('UPDATE families SET contact_opt_out=0 WHERE id=?1',x.f);
    expect((await stage([x.t])).rows.map(r=>r.scheduled_at)).toEqual([base]);
  });
  it('concurrent enqueue loses with 409; replay is a no-op and audit is not duplicated',async()=>{
    const x=await fixture(),a=context(),b=context();
    expect((await stageTrialReminderBatch(a,[x.t],'whatsapp')).rows).toHaveLength(1);
    expect((await stageTrialReminderBatch(b,[x.t],'whatsapp')).rows).toHaveLength(1);
    await a.tx.commitByRuntime();const settled=await snapshot();
    await expect(b.tx.commitByRuntime()).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(settled);
    expect((await stage([x.t])).rows).toEqual([]);expect(await snapshot()).toEqual(settled);
  });
  it.each([
    ["UPDATE families SET contact_opt_out=1 WHERE id=?1",'family'],
    ["UPDATE families SET language='ar' WHERE id=?1",'family'],
    ["UPDATE families SET timezone='Africa/Cairo' WHERE id=?1",'family'],
    ["UPDATE family_contacts SET has_whatsapp=0 WHERE family_id=?1",'family'],
    ["UPDATE trials SET status='cancelled' WHERE id=?1",'trial'],
    ["UPDATE trials SET starts_at='2026-01-16T13:00:00.000Z' WHERE id=?1",'trial'],
  ])('commit-time guard rolls back after concurrent change: %s',async(sql,target)=>{
    const x=await fixture(),ctx=context();expect((await stageTrialReminderBatch(ctx,[x.t],'whatsapp')).rows).toHaveLength(1);
    await run(sql,target==='family'?x.f:x.t);const settled=await snapshot();
    await expect(ctx.tx.commitByRuntime()).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(settled);
  });
  it.each([false,true])('reschedule cancels old active row and only changed start creates a new intent (%s)',async changed=>{
    const x=await fixture();await stage([x.t]);const old=await get(x.t);
    const start=iso(Date.parse(trial().starts_at)+(changed?H:0)),newId=await rebook(x,start),now=new Date(clock.getTime()+(changed?H:0));
    const r=await stage([newId],now);expect(r.cancelled).toBe(1);expect(r.rows).toHaveLength(changed?1:0);
    expect(await get(x.t)).toEqual({...old,status:'cancelled',updated_at:now.toISOString()});
    if(changed)expect(await get(newId)).toMatchObject({status:'pending',dedupe_key:newId+':trial_reminder_24h:whatsapp',expires_at:start});
    else{expect(await get(newId)).toBeNull();skip(r,'same_start_rebook');}
    const settled=await snapshot();expect((await stage([newId],now)).cancelled).toBe(0);expect(await snapshot()).toEqual(settled);
  });
  it('reconciles leased expired rows but preserves terminal delivery history',async()=>{
    const x=await fixture();await stage([x.t]);const old=await get(x.t),id=old!.id as string,leaseToken=ulid();
    await stage([x.t],clock,'email');const accepted=(await env.DB.prepare("SELECT id FROM notification_queue WHERE trial_id=?1 AND channel='email'").bind(x.t).first<{id:string}>())!.id;
    await run("UPDATE notification_queue SET status='leased',attempts=1,lease_token=?2,lease_until=?3 WHERE id=?1",accepted,ulid(),iso(clock.getTime()+PLANNING_WINDOW_MS));
    await run("UPDATE notification_queue SET status='sent',external_id=?2,lease_token=NULL,lease_until=NULL WHERE id=?1",accepted,ulid());
    const terminal=await env.DB.prepare('SELECT * FROM notification_queue WHERE id=?1').bind(accepted).first();
    await run("UPDATE notification_queue SET status='leased',attempts=1,lease_token=?2,lease_until=?3 WHERE id=?1",id,leaseToken,iso(clock.getTime()+PLANNING_WINDOW_MS));
    const end=new Date(trial().starts_at);expect((await stage([x.t],end)).cancelled).toBe(1);
    expect(await env.DB.prepare('SELECT * FROM notification_queue WHERE id=?1').bind(id).first()).toMatchObject({status:'cancelled',attempts:1,lease_token:null,lease_until:null});
    expect(await env.DB.prepare('SELECT * FROM notification_queue WHERE id=?1').bind(accepted).first()).toEqual(terminal);
    const settled=await snapshot();expect((await stage([x.t],end)).cancelled).toBe(0);expect(await snapshot()).toEqual(settled);
  });
  it('rejects oversize batches before writes and returns empty batch safely',async()=>{
    const ctx=context(),before=await snapshot();
    await expect(stageTrialReminderBatch(ctx,Array.from({length:REMINDER_BATCH_LIMIT+1},(_,i)=>'fake_'+i),'whatsapp')).rejects.toThrow('invalid reminder batch');
    expect(await stageTrialReminderBatch(ctx,[],'whatsapp')).toEqual({rows:[],skipped:[],cancelled:0});expect(ctx.tx.pending).toBe(0);expect(await snapshot()).toEqual(before);
  });
});

describe('N2 mutation hardening: independent quiet-hour bounds',()=>{
  it('non-wrapping local 01:00–05:00 includes start, excludes end and leaves 00:59 unchanged',()=>{
    const settings={...defaults,'notifications.quiet_hours_start':1,'notifications.quiet_hours_end':5},f=family({timezone:'Africa/Cairo'});
    // January Cairo is UTC+02:00; all dates are fixed, with a 24-hour lead.
    const before='2026-01-14T22:59:00.000Z',begin='2026-01-14T23:00:00.000Z',end='2026-01-15T03:00:00.000Z';
    const atDue=(due:string)=>trial({starts_at:iso(Date.parse(due)+24*H)});
    expect(row24(plan(atDue(before),f,new Date(before),settings))?.scheduled_at).toBe(before);
    expect(row24(plan(atDue(begin),f,new Date(begin),settings))).toBeUndefined();
    expect(row24(plan(atDue(begin),f,new Date(end),settings))?.scheduled_at).toBe(end);
    expect(row24(plan(atDue(end),f,new Date(end),settings))?.scheduled_at).toBe(end);
  });
  it('a repeated two-hour DST interval can resolve quiet end before nominal; fail closed',()=>{
    const settings={...defaults,'notifications.quiet_hours_start':1,'notifications.quiet_hours_end':2},f=family({timezone:'Antarctica/Troll'});
    // On 2026-10-25 Troll falls back from UTC+02 to UTC+00. Local 01:30 (second occurrence)
    // is 01:30Z; local 02:00 (first occurrence, shared compatible conversion) is 00:00Z.
    // At 00:00Z the mutant without adjusted>nominal would enqueue the too-early intent.
    const nominal='2026-10-25T01:30:00.000Z',firstEnd='2026-10-25T00:00:00.000Z';
    const t=trial({starts_at:iso(Date.parse(nominal)+24*H)}),r=plan(t,f,new Date(firstEnd),settings);
    expect(r.rows).toEqual([]);skip(r,'invalid_quiet_end','trial_reminder_24h');
  });
  it('a nonexistent DST quiet end may resolve into quiet hours again; fail closed',()=>{
    const settings={...defaults,'notifications.quiet_hours_start':1,'notifications.quiet_hours_end':0},f=family({timezone:'Africa/Cairo'});
    // Midnight 2026-04-24 is skipped in Cairo. Compatible conversion of 00:00
    // resolves to local 01:00 (22:00Z), inside the next quiet interval.
    const nominal='2026-04-23T20:00:00.000Z',shifted='2026-04-23T22:00:00.000Z';
    const t=trial({starts_at:iso(Date.parse(nominal)+24*H)}),r=plan(t,f,new Date(shifted),settings);
    expect(r.rows).toEqual([]);skip(r,'invalid_quiet_end','trial_reminder_24h');
  });
});
describe('N2 mutation hardening: real D1 reconciliation and predecessor race',()=>{
  beforeEach(async()=>{await clean();await resetFamilies();});afterEach(clean);
  it('cancels a pending intent once its still-booked trial start is past; replay does not write',async()=>{
    const x=await fixture();await stage([x.t]);const old=await get(x.t),now=new Date(Date.parse(trial().starts_at)+1);
    expect(old).toMatchObject({status:'pending',expires_at:trial().starts_at});
    expect(await env.DB.prepare('SELECT status,starts_at FROM trials WHERE id=?1').bind(x.t).first()).toEqual({status:'booked',starts_at:trial().starts_at});
    const before=await snapshot(),r=await stage([x.t],now);expect(r.cancelled).toBe(1);expect(r.rows).toEqual([]);skip(r,'trial_expired');
    expect(await get(x.t)).toEqual({...old,status:'cancelled',updated_at:now.toISOString()});
    const settled=await snapshot();expect(settled[1]).toHaveLength(before[1]!.length+1);expect(settled.slice(2)).toEqual(before.slice(2));
    expect((await stage([x.t],now)).cancelled).toBe(0);expect(await snapshot()).toEqual(settled);
  });
  it('cancels a pending intent whose immutable expiry now exceeds an earlier future trial start',async()=>{
    const x=await fixture();await stage([x.t]);const old=await get(x.t),moved=iso(Date.parse(trial().starts_at)-H);
    expect(old).toMatchObject({status:'pending',expires_at:trial().starts_at});
    // The N1 insert guard was satisfied originally. A subsequent change to the trial
    // itself can invalidate that relationship; no queue trigger is disabled.
    await run('UPDATE trials SET starts_at=?2 WHERE id=?1',x.t,moved);
    expect(await env.DB.prepare('SELECT status,starts_at FROM trials WHERE id=?1').bind(x.t).first()).toEqual({status:'booked',starts_at:moved});
    expect(moved>base).toBe(true);expect(String(old!.expires_at)>moved).toBe(true);
    expect(await get(x.t)).toEqual(old);
    const before=await snapshot(),r=await stage([x.t]);expect(r.cancelled).toBe(1);expect(r.rows).toEqual([]);
    expect(await get(x.t)).toEqual({...old,status:'cancelled',updated_at:base});
    const settled=await snapshot();expect(settled[1]).toHaveLength(before[1]!.length+1);expect(settled.slice(2)).toEqual(before.slice(2));
    expect((await stage([x.t])).cancelled).toBe(0);expect(await snapshot()).toEqual(settled);
  });
  it('predecessor start changes after staging replacement: conflict rolls back old cancellation and new intent',async()=>{
    const x=await fixture();await stage([x.t]);const old=await get(x.t),start=iso(Date.parse(trial().starts_at)+H),newId=await rebook(x,start),now=new Date(clock.getTime()+H),ctx=context(now);
    const staged=await stageTrialReminderBatch(ctx,[newId],'whatsapp');
    expect(staged.cancelled).toBe(1);expect(staged.rows.map(r=>r.dedupe_key)).toEqual([newId+':trial_reminder_24h:whatsapp']);expect(ctx.tx.pending).toBe(2);
    const successor=await env.DB.prepare('SELECT * FROM trials WHERE id=?1').bind(newId).first(),predecessor=await env.DB.prepare('SELECT * FROM trials WHERE id=?1').bind(x.t).first();
    // Change only the predecessor start, making this a same-start rebooking.
    await run('UPDATE trials SET starts_at=?2 WHERE id=?1',x.t,start);
    expect(await env.DB.prepare('SELECT * FROM trials WHERE id=?1').bind(newId).first()).toEqual(successor);
    expect(await env.DB.prepare('SELECT * FROM trials WHERE id=?1').bind(x.t).first()).toEqual({...predecessor,starts_at:start});
    const settled=await snapshot();await expect(ctx.tx.commitByRuntime()).rejects.toMatchObject({code:'conflict',message:STALE});
    expect(await snapshot()).toEqual(settled);expect(await get(x.t)).toEqual(old);expect(await get(newId)).toBeNull();
    const replay=await stage([newId],now);expect(replay.cancelled).toBe(1);expect(replay.rows).toEqual([]);skip(replay,'same_start_rebook');
    expect(await get(x.t)).toMatchObject({status:'cancelled'});expect(await get(newId)).toBeNull();
  });
});

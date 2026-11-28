// N1: schema, status machine, registry and privacy lifecycle only. No planner, adapter or send.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONFIG_REGISTRY, configDefinition, isConfigValue } from '../src/config/registry';
import { resolveConfigValue, readConfig } from '../src/config/read';
import { buildConfigChange, type HistoryRow } from '../src/config/history';
import { ulid } from '../src/shared/ulid';
import { def as tasks } from '../src/modules/tasks/module';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
import { runOutbox } from '../src/worker/outbox';
import { createCard, frt, req, resetFamilies } from './support/families-harness';

const table='notification_queue',at='2026-01-15T12:00:00.000Z',scheduled='2030-01-01T12:00:00.000Z',expires='2030-01-02T12:00:00.000Z',leasedUntil='2030-01-01T12:05:00.000Z';
const guardNames=['notification_queue_no_replace','notification_queue_insert_guard','notification_queue_no_delete','notification_queue_family_move','notification_queue_intent_locked','notification_queue_status_guard','notification_queue_active_guard'];
const defs=CONFIG_REGISTRY.filter(d=>d.group==='notifications');
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t=table)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const get=async(id:string)=>env.DB.prepare('SELECT * FROM notification_queue WHERE id=?1').bind(id).first<Record<string,unknown>>();
const triggers=async(t=table)=>(await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name=?1 ORDER BY name").bind(t).all<{name:string;sql:string}>()).results;
async function clean(){
  const all=[...await triggers(),...await triggers('settings_change_history')],deletes=all.filter(t=>t.name==='notification_queue_no_delete'||t.name==='settings_history_no_delete');
  expect(deletes).toHaveLength(2);
  await env.DB.batch([...deletes.map(t=>env.DB.prepare('DROP TRIGGER '+t.name)),env.DB.prepare('DELETE FROM notification_queue'),env.DB.prepare('DELETE FROM settings_change_history'),...deletes.map(t=>env.DB.prepare(t.sql)),env.DB.prepare('DELETE FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(defs.map(d=>d.key)))]);
  expect([...await triggers(),...await triggers('settings_change_history')]).toEqual(all);
}
beforeEach(async()=>{await clean();await resetFamilies();});afterEach(clean);
async function fixture(phone='+12125550180'){
  const f=(await createCard(phone)).family.id,c=ulid(),t=ulid(),teacher=ulid();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)").bind(teacher,at),
    env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)").bind(c,f,at),
    env.DB.prepare("INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?6,?6)").bind(t,c,f,teacher,expires,at),
  ]);return {f,t};
}
type Kind='trial_reminder_24h'|'trial_reminder_1h';
type Channel='whatsapp'|'email';
const intent=(f:string,t:string,kind:Kind='trial_reminder_24h',channel:Channel='whatsapp')=>({id:ulid(),family_id:f,trial_id:t,kind,channel,template_key:kind,language:'en',dedupe_key:t+':'+kind+':'+channel,scheduled_at:scheduled,expires_at:expires,status:'pending',attempts:0,next_attempt_at:scheduled,lease_until:null as string|null,lease_token:null as string|null,external_id:null as string|null,last_error_code:null as string|null,created_at:at,created_by:'user:u_admin',updated_at:at,deleted_at:null});
type Intent=ReturnType<typeof intent>;
async function insert(q:Intent,replace=false){
  const entries=Object.entries(q);await run('INSERT '+(replace?'OR REPLACE ':'')+'INTO notification_queue('+entries.map(([k])=>k).join(',')+') VALUES('+entries.map((_,i)=>'?'+(i+1)).join(',')+')',...entries.map(([,v])=>v));
}
async function lease(id:string){await run("UPDATE notification_queue SET status='leased',attempts=attempts+1,lease_token=?2,lease_until=?3 WHERE id=?1",id,ulid(),leasedUntil);}
async function sent(id:string){await run("UPDATE notification_queue SET status='sent',external_id=?2,lease_token=NULL,lease_until=NULL WHERE id=?1",id,ulid());}
async function cancel(id:string){await run("UPDATE notification_queue SET status='cancelled',lease_token=NULL,lease_until=NULL WHERE id=?1",id);}
async function dead(id:string){await run("UPDATE notification_queue SET status='dead_letter',last_error_code='attempts_exhausted',lease_token=NULL,lease_until=NULL WHERE id=?1",id);}
async function unchanged(fn:()=>Promise<unknown>,message:RegExp){const before=await rows();await expect(fn()).rejects.toThrow(message);expect(await rows()).toEqual(before);}
const updated=async(f:string)=>(await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(f).first<{updated_at:string}>())!.updated_at;
const flush=()=>runOutbox(env,frt,new Date());
describe('N1 queue schema and state machine',()=>{
  it('owns only intent metadata, has all DB guards, and is registered in privacy',async()=>{
    expect((await triggers()).map(t=>t.name)).toEqual([...guardNames].sort());
    expect(tasks.tables).toContain(table);expect(PRIVACY_REGISTRY[table]).toMatchObject({owner:'tasks',personal:{}});
    const cols=(await env.DB.prepare("PRAGMA table_info('notification_queue')").all<{name:string}>()).results.map(c=>c.name);
    expect([...cols].sort()).toEqual([...PRIVACY_REGISTRY[table]!.other].sort());
    expect(cols).not.toContain('body');expect(cols).not.toContain('phone_e164');expect(cols).not.toContain('child_name');
    const indexes=(await env.DB.prepare("PRAGMA index_list('notification_queue')").all<{name:string;unique:number}>()).results;
    let uniqueDedupe=false;
    for(const idx of indexes.filter(i=>i.unique===1)){
      const c=(await env.DB.prepare('SELECT name FROM pragma_index_info(?1)').bind(idx.name).all<{name:string}>()).results;
      if(c.length===1&&c[0]!.name==='dedupe_key')uniqueDedupe=true;
    }
    expect(uniqueDedupe).toBe(true);
  });
  it('deduplicates across states, prevents replacement/deletion, permits independent channel and kind',async()=>{
    const {f,t}=await fixture(),q=intent(f,t);await insert(q);
    await unchanged(()=>insert({...q,id:ulid()}),/notification_queue_append_only/);
    await unchanged(()=>insert({...q,id:ulid()},true),/notification_queue_append_only/);
    await unchanged(()=>insert({...q,dedupe_key:'fake_other_key'}),/notification_queue_append_only/);
    await unchanged(()=>run('DELETE FROM notification_queue WHERE id=?1',q.id),/notification_queue_append_only/);
    await unchanged(()=>insert({...q,id:ulid(),dedupe_key:'fake_other_key'}),/CHECK constraint failed/i);
    await insert(intent(f,t,'trial_reminder_1h'));await insert(intent(f,t,'trial_reminder_24h','email'));await cancel(q.id);
    await unchanged(()=>insert({...q,id:ulid()}),/notification_queue_append_only/);
    expect(await rows()).toHaveLength(3);
  });
  it('enforces pending -> leased -> pending -> leased -> sent with required lease and external reference',async()=>{
    const {f,t}=await fixture(),q=intent(f,t);await insert(q);
    await unchanged(()=>run("UPDATE notification_queue SET status='sent',attempts=1,external_id=?2 WHERE id=?1",q.id,ulid()),/notification_queue_transition/);
    await unchanged(()=>run("UPDATE notification_queue SET status='dead_letter',attempts=1,last_error_code='fake' WHERE id=?1",q.id),/notification_queue_transition/);
    await unchanged(()=>run("UPDATE notification_queue SET status='leased',attempts=1 WHERE id=?1",q.id),/CHECK constraint failed/i);
    await lease(q.id);expect(await get(q.id)).toMatchObject({status:'leased',attempts:1});
    await unchanged(()=>run("UPDATE notification_queue SET status='sent',lease_token=NULL,lease_until=NULL WHERE id=?1",q.id),/CHECK constraint failed/i);
    await run("UPDATE notification_queue SET status='pending',lease_token=NULL,lease_until=NULL,last_error_code='retryable' WHERE id=?1",q.id);
    await lease(q.id);await sent(q.id);expect(await get(q.id)).toMatchObject({status:'sent',attempts:2,lease_token:null,lease_until:null,external_id:expect.any(String)});
  });
  it.each(['sent','cancelled','dead_letter'] as const)('terminal %s blocks reopening and changes to delivery facts',async status=>{
    const {f,t}=await fixture(),q=intent(f,t);await insert(q);await lease(q.id);
    if(status==='sent')await sent(q.id);else if(status==='cancelled')await cancel(q.id);else await dead(q.id);
    expect(await get(q.id)).toMatchObject({status});
    await unchanged(()=>run("UPDATE notification_queue SET status='pending',external_id=NULL WHERE id=?1",q.id),/notification_queue_transition/);
    await unchanged(()=>run('UPDATE notification_queue SET attempts=attempts+1 WHERE id=?1',q.id),/notification_queue_transition/);
    await unchanged(()=>run("UPDATE notification_queue SET last_error_code='changed' WHERE id=?1",q.id),/notification_queue_transition/);
    await unchanged(()=>run('UPDATE notification_queue SET updated_at=?2 WHERE id=?1',q.id,scheduled),/notification_queue_transition/);
    await unchanged(()=>run("UPDATE notification_queue SET language='ar' WHERE id=?1",q.id),/notification_queue_intent_locked/);
    await unchanged(()=>insert({...q,id:ulid()},true),/notification_queue_append_only/);
    await unchanged(()=>run('DELETE FROM notification_queue WHERE id=?1',q.id),/notification_queue_append_only/);
  });
  it('rejects invalid new rows, wrong family/trial, closed trial and arbitrary family moves',async()=>{
    const {f,t}=await fixture(),other=(await createCard('+12125550181')).family.id,q=intent(f,t);
    await unchanged(()=>insert({...q,status:'cancelled'}),/notification_queue_unavailable/);
    await unchanged(()=>insert({...q,attempts:1}),/notification_queue_unavailable/);
    await unchanged(()=>insert({...q,family_id:other}),/notification_queue_unavailable/);
    await insert(q);
    await unchanged(()=>run('UPDATE notification_queue SET family_id=?2 WHERE id=?1',q.id,other),/notification_queue_family_move/);
    await unchanged(()=>run('UPDATE notification_queue SET attempts=6 WHERE id=?1',q.id),/CHECK constraint failed/i);
    await run("UPDATE trials SET status='cancelled' WHERE id=?1",t);
    await unchanged(()=>insert(intent(f,t,'trial_reminder_1h')),/notification_queue_unavailable/);
  });
});
describe('N1 privacy lifecycle via existing family routes and Tasks handlers',()=>{
  it('moves pending and terminal rows to canonical family, preserving terminal facts; erasure cancels only active intents',async()=>{
    const {f,t}=await fixture(),target=(await createCard('+12125550181')).family.id;
    const a=intent(f,t),b=intent(f,t,'trial_reminder_1h'),c=intent(f,t,'trial_reminder_24h','email');
    await insert(a);await insert(b);await insert(c);await lease(b.id);await sent(b.id);await lease(c.id);
    const finalBefore=await get(b.id),pendingBefore=await get(a.id);
    const merged=await req('POST','/families/'+target+'/merge','admin',{source_family_id:f,expected_updated_at:await updated(target),source_expected_updated_at:await updated(f)});
    expect(merged.status).toBe(200);await flush();
    const after=await get(b.id);expect(after).toEqual({...finalBefore,family_id:target,updated_at:after!.updated_at});
    expect(await get(a.id)).toMatchObject({family_id:target,status:'pending',dedupe_key:pendingBefore!.dedupe_key});
    expect(await get(c.id)).toMatchObject({family_id:target,status:'leased'});
    const erased=await req('POST','/families/'+target+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await updated(target)});
    expect(erased.status).toBe(200);await flush();
    for(const id of [a.id,c.id])expect(await get(id)).toMatchObject({family_id:target,status:'cancelled',lease_until:null,lease_token:null});
    expect(await get(b.id)).toEqual(after);
    await unchanged(()=>insert(intent(target,t,'trial_reminder_1h','email')),/notification_queue_unavailable/);
    await unchanged(()=>insert(intent(f,t,'trial_reminder_1h','email')),/notification_queue_unavailable/);
  });
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it.each([false,true])('cancels a future booked trial and its pending reminder on erasure (merged ancestor=%s), once only',async merged=>{
    const {f,t}=await fixture(),q=intent(f,t),pastTrial=ulid(),attended=ulid(),pastStart=new Date(Date.now()-86400000).toISOString();
    await insert(q);
    // Preserve historical states and exercise the existing report-plan erasure.
    await run("INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at) SELECT ?2,child_id,family_id,teacher_id,?3,duration_min,'booked',created_at,updated_at FROM trials WHERE id=?1",t,pastTrial,pastStart);
    await run("INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,status,report_plan,created_at,updated_at) SELECT ?2,child_id,family_id,teacher_id,?3,duration_min,'attended','Fake historical plan',created_at,updated_at FROM trials WHERE id=?1",t,attended,pastStart);
    const other=await fixture('+12125550182'),otherQ=intent(other.f,other.t);await insert(otherQ);
    const target=merged?(await createCard('+12125550181')).family.id:f;
    if(merged)await run('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',f,target,at);
    const trial=async(id:string)=>env.DB.prepare('SELECT status,starts_at,report_plan,deleted_at,updated_at FROM trials WHERE id=?1').bind(id).first();
    const cancellationAudits=async()=>(await env.DB.prepare("SELECT before_json,after_json FROM audit_log WHERE entity='trials' AND entity_id=?1 AND action='cancel'").bind(t).all<{before_json:string;after_json:string}>()).results;
    const queueAudits=async()=>(await env.DB.prepare("SELECT id FROM audit_log WHERE entity='notification_queue' AND entity_id=?1 AND action='anonymize'").bind(target).all()).results;
    expect(await trial(t)).toMatchObject({status:'booked',starts_at:expires,deleted_at:null});expect(await get(q.id)).toMatchObject({status:'pending'});
    expect((await req('POST','/families/'+target+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await updated(target)})).status).toBe(200);await flush();
    expect(await trial(t)).toMatchObject({status:'cancelled',starts_at:expires,deleted_at:null,report_plan:null});
    expect(await get(q.id)).toMatchObject({status:'cancelled',lease_token:null,lease_until:null});
    expect(await trial(pastTrial)).toMatchObject({status:'booked',starts_at:pastStart});
    expect(await trial(attended)).toMatchObject({status:'attended',starts_at:pastStart,report_plan:'[REDACTED]'});
    expect(await trial(other.t)).toMatchObject({status:'booked'});expect(await get(otherQ.id)).toMatchObject({status:'pending'});
    const audits=await cancellationAudits();expect(audits).toHaveLength(1);
    expect(JSON.parse(audits[0]!.before_json)).toEqual({status:'booked'});
    expect(JSON.parse(audits[0]!.after_json)).toEqual({status:'cancelled',reason:'family_anonymized'});
    expect(await queueAudits()).toHaveLength(1);
    const cancelled=await trial(t),reminder=await get(q.id);
    expect((await req('POST','/families/'+target+'/anonymize','admin',{reason:'erasure_request'})).status).toBe(200);await flush();
    expect(await trial(t)).toEqual(cancelled);expect(await get(q.id)).toEqual(reminder);
    expect(await cancellationAudits()).toEqual(audits);expect(await queueAudits()).toHaveLength(1);
  });
  it('opt-out cancels both active states, does not touch sent rows, blocks fresh intents or leasing',async()=>{
    const {f,t}=await fixture(),a=intent(f,t),b=intent(f,t,'trial_reminder_1h'),c=intent(f,t,'trial_reminder_24h','email');
    await insert(a);await insert(b);await insert(c);await lease(b.id);await lease(c.id);await sent(c.id);const final=await get(c.id);
    expect((await req('POST','/families/'+f+'/opt-out','admin',{opt_out:true,expected_updated_at:await updated(f)})).status).toBe(200);await flush();
    for(const id of [a.id,b.id])expect(await get(id)).toMatchObject({status:'cancelled',lease_until:null,lease_token:null});
    expect(await get(c.id)).toEqual(final);
    await unchanged(()=>insert(intent(f,t,'trial_reminder_1h','email')),/notification_queue_unavailable/);
    await unchanged(()=>lease(a.id),/notification_queue_transition|notification_queue_unavailable/);
  });
  it('opt-out before event processing blocks new leases and provider acceptance at the DB boundary',async()=>{
    const {f,t}=await fixture(),a=intent(f,t),b=intent(f,t,'trial_reminder_1h');
    await insert(a);await insert(b);await lease(b.id);
    // The family update has committed; its outbox handler has not run yet.
    await run('UPDATE families SET contact_opt_out=1 WHERE id=?1',f);
    await unchanged(()=>lease(a.id),/notification_queue_unavailable/);
    await unchanged(()=>sent(b.id),/notification_queue_unavailable/);
    await unchanged(()=>insert(intent(f,t,'trial_reminder_24h','email')),/notification_queue_unavailable/);
    await cancel(a.id);await cancel(b.id);
    expect(await get(b.id)).toMatchObject({status:'cancelled',lease_token:null,lease_until:null});
  });
  it('merge into opted-out family moves references and cancels active intents in the same handler',async()=>{
    const {f,t}=await fixture(),target=(await createCard('+12125550181')).family.id,a=intent(f,t),b=intent(f,t,'trial_reminder_1h');
    await insert(a);await insert(b);await lease(b.id);
    expect((await req('POST','/families/'+target+'/opt-out','admin',{opt_out:true,expected_updated_at:await updated(target)})).status).toBe(200);
    const merged=await req('POST','/families/'+target+'/merge','admin',{source_family_id:f,expected_updated_at:await updated(target),source_expected_updated_at:await updated(f)});
    expect(merged.status).toBe(200);await flush();
    for(const id of [a.id,b.id])expect(await get(id)).toMatchObject({family_id:target,status:'cancelled',lease_until:null,lease_token:null});
  });
  it('late anonymize event cancels active rows on a merged ancestor even if merge handler has not moved them',async()=>{
    const {f,t}=await fixture(),target=(await createCard('+12125550181')).family.id,q=intent(f,t);
    await insert(q);await lease(q.id);
    // Simulate delayed merge dispatch with the actual family chain and a real anonymize route.
    await run('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',f,target,at);
    expect((await req('POST','/families/'+target+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await updated(target)})).status).toBe(200);await flush();
    expect(await get(q.id)).toMatchObject({family_id:f,status:'cancelled',lease_token:null,lease_until:null});
  });
});
const insertHistory=(h:HistoryRow)=>run('INSERT INTO settings_change_history(id,setting_key,old_value_json,new_value_json,changed_by,changed_at,reason,effective_from) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)',h.id,h.setting_key,h.old_value_json,h.new_value_json,h.changed_by,h.changed_at,h.reason,h.effective_from);
describe('N1 registry and widened history schema',()=>{
  it.each(defs)('validates $key and persists both integer endpoints, rejects out-of-range and wrong types',async d=>{
    expect(configDefinition(d.key)).toMatchObject({class:2,approval:true,sensitive:true});
    expect(await readConfig(env.DB,d.key)).toBe(d.default);
    for(const v of [d.min-1,d.max+1,1.5,'1',true,null])expect(isConfigValue(d,v)).toBe(false);
    for(const raw of [String(d.min-1),String(d.max+1),'1.5','"1"','true','null','{'])expect(resolveConfigValue(d,raw)).toBe(d.default);
    const h=buildConfigChange({id:ulid(),key:d.key,oldValue:d.min,newValue:d.max,actor:'user:u_admin',reason:'Fake policy change',now:new Date(at)}).historyRow;
    await insertHistory(h);await insertHistory({...h,id:ulid(),old_value_json:String(d.max),new_value_json:String(d.min)});
    const before=await rows('settings_change_history');
    for(const v of [String(d.min-1),String(d.max+1)])for(const col of ['old_value_json','new_value_json'] as const){
      await expect(insertHistory({...h,id:ulid(),[col]:v})).rejects.toThrow(/CHECK constraint failed/i);expect(await rows('settings_change_history')).toEqual(before);
    }
    expect((await triggers('settings_change_history')).map(t=>t.name)).toEqual(['settings_history_no_delete','settings_history_no_replace','settings_history_no_update']);
  });
  it('0027 preserves existing history and its guards when upgrading a populated 0026 table',async()=>{
    const old=env.TEST_MIGRATIONS.find(m=>m.name.startsWith('0026_'))!,next=env.TEST_MIGRATIONS.find(m=>m.name.startsWith('0027_'))!;
    const split=next.queries.findIndex(q=>q.includes('CREATE TABLE notification_queue'));expect(split).toBeGreaterThan(0);
    const upgrade=next.queries.slice(0,split),oldSchema=old.queries,guardSql=await triggers('settings_change_history');
    const h=buildConfigChange({id:ulid(),key:'finance.max_allocations',oldValue:10,newValue:3,actor:'user:u_admin',reason:'Fake existing change',now:new Date(at)}).historyRow;
    await env.DB.batch([env.DB.prepare('DROP TABLE settings_change_history'),...oldSchema.map(q=>env.DB.prepare(q))]);
    try{
      await insertHistory(h);const before=await rows('settings_change_history');
      await env.DB.batch(upgrade.map(q=>env.DB.prepare(q)));
      expect(await rows('settings_change_history')).toEqual(before);expect(await triggers('settings_change_history')).toEqual(guardSql);
      const newRow=buildConfigChange({id:ulid(),key:'notifications.max_send_attempts',oldValue:5,newValue:3,actor:'user:u_admin',reason:'Fake new change',now:new Date(at)}).historyRow;
      await insertHistory(newRow);await expect(run('DELETE FROM settings_change_history WHERE id=?1',h.id)).rejects.toThrow(/settings_history_append_only/);
      await expect(run("UPDATE settings_change_history SET reason='Rewritten' WHERE id=?1",h.id)).rejects.toThrow(/settings_history_append_only/);
      expect((await env.DB.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
    }finally{
      // Recreate the latest history schema even if the upgrade assertion failed.
      await env.DB.batch([env.DB.prepare('DROP TABLE settings_change_history'),...oldSchema.map(q=>env.DB.prepare(q)),...upgrade.map(q=>env.DB.prepare(q))]);
    }
  });
});

describe('N1 mutation hardening: independent queue bounds and external reference uniqueness',()=>{
  it('expiry may equal or precede trial start but must never exceed it',async()=>{
    const {f,t}=await fixture(),q=intent(f,t),start=Date.parse(expires);
    expect(await env.DB.prepare('SELECT starts_at FROM trials WHERE id=?1').bind(t).first()).toEqual({starts_at:expires});
    const beforeStart=new Date(start-1).toISOString(),afterStart=new Date(start+1).toISOString();
    // Valid UTC dates and scheduling interval: isolate the trial-start predicate.
    await unchanged(()=>insert({...q,expires_at:afterStart}),/notification_queue_unavailable/);
    await insert({...q,expires_at:beforeStart});
    const equal=intent(f,t,'trial_reminder_1h');await insert({...equal,expires_at:expires});
    expect(await get(q.id)).toMatchObject({expires_at:beforeStart,status:'pending'});
    expect(await get(equal.id)).toMatchObject({expires_at:expires,status:'pending'});
    expect(await rows()).toHaveLength(2);
  });
  it('template_key must match kind on insertion, even when both are known reminder keys',async()=>{
    const {f,t}=await fixture(),q=intent(f,t),other=intent(f,t,'trial_reminder_1h');
    await unchanged(()=>insert({...q,template_key:'trial_reminder_1h'}),/CHECK constraint failed/i);
    await unchanged(()=>insert({...other,template_key:'trial_reminder_24h'}),/CHECK constraint failed/i);
    await insert(q);await insert(other);
    expect(await get(q.id)).toMatchObject({kind:q.kind,template_key:q.kind});
    expect(await get(other.id)).toMatchObject({kind:other.kind,template_key:other.kind});
  });
  it('expiry must be strictly later than scheduled_at, independently of trial start',async()=>{
    const {f,t}=await fixture(),q=intent(f,t),s=Date.parse(scheduled);
    for(const expires_at of [scheduled,new Date(s-1).toISOString()]){
      await unchanged(()=>insert({...q,expires_at}),/CHECK constraint failed/i);
    }
    const valid=new Date(s+1).toISOString();await insert({...q,expires_at:valid});
    expect(await get(q.id)).toMatchObject({scheduled_at:scheduled,expires_at:valid});
  });
  it('next_attempt_at cannot precede scheduled_at; equality is valid on insert and retry update',async()=>{
    const {f,t}=await fixture(),q=intent(f,t),earlier=new Date(Date.parse(scheduled)-1).toISOString();
    await unchanged(()=>insert({...q,next_attempt_at:earlier}),/CHECK constraint failed/i);
    await insert(q);expect(await get(q.id)).toMatchObject({next_attempt_at:scheduled});
    await lease(q.id);
    const retry=(when:string)=>run("UPDATE notification_queue SET status='pending',next_attempt_at=?2,lease_token=NULL,lease_until=NULL,last_error_code='retryable' WHERE id=?1",q.id,when);
    await unchanged(()=>retry(earlier),/CHECK constraint failed/i);
    await retry(scheduled);expect(await get(q.id)).toMatchObject({status:'pending',attempts:1,next_attempt_at:scheduled,lease_token:null,lease_until:null});
  });
  it('non-null external IDs are unique per channel at leased-to-sent transition, not across channels',async()=>{
    const {f,t}=await fixture(),a=intent(f,t),b=intent(f,t,'trial_reminder_1h'),c=intent(f,t,'trial_reminder_24h','email'),external=ulid();
    // Distinct dedupe keys, and all rows start with NULL external_id.
    for(const q of [a,b,c]){await insert(q);await lease(q.id);}
    const accept=(id:string,ref:string)=>run("UPDATE notification_queue SET status='sent',external_id=?2,lease_token=NULL,lease_until=NULL WHERE id=?1",id,ref);
    await accept(a.id,external);
    // UPDATE, not INSERT: the no-replace insert trigger cannot mask a missing unique index.
    await unchanged(()=>accept(b.id,external),/UNIQUE constraint failed: notification_queue\.channel, notification_queue\.external_id/i);
    expect(await get(b.id)).toMatchObject({status:'leased',external_id:null,lease_token:expect.any(String)});
    await accept(c.id,external);expect(await get(c.id)).toMatchObject({status:'sent',channel:'email',external_id:external});
    const other=ulid();await accept(b.id,other);
    expect(await get(a.id)).toMatchObject({status:'sent',channel:'whatsapp',external_id:external});
    expect(await get(b.id)).toMatchObject({status:'sent',channel:'whatsapp',external_id:other});
    expect(await rows()).toHaveLength(3);
  });
});

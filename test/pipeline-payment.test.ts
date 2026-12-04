// Partial Task 9 — Billing Slice 1 (B), UNREVIEWED. Fictional fixtures only.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Equal receipts in this older scenario are intentional; acknowledge only the specified writes.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { StageKey } from '../src/contracts/types';
import type { EventEnvelope } from '../src/contracts/events';
import { ulid } from '../src/shared/ulid';
import { TxImpl } from '../src/worker/tx';
import { dispatchEvent } from '../src/worker/outbox';
import { def } from '../src/modules/pipeline/module';
import { onPaymentRecorded } from '../src/modules/pipeline/handlers';
import { computeStage, funnelCounts } from '../src/modules/pipeline/queries';
import { createCard, frt, req, resetFamilies } from './support/families-harness';
import { call, count } from './support/harness';

const at='2026-01-15T12:00:00.000Z',from='0100-01-01T00:00:00.000Z',to='9999-01-01T00:00:00.000Z';
const actor='handler:pipeline.onPaymentRecorded' as const;
const key=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const family=async(n=1)=>(await createCard('+121255501'+String(50+n).padStart(2,'0'))).family.id;
const cache=(f:string)=>env.DB.prepare('SELECT stage_key,lost_reason_key,disqualify_reason_key,updated_at FROM families WHERE id=?1').bind(f).first<{stage_key:StageKey;lost_reason_key:string|null;disqualify_reason_key:string|null;updated_at:string}>();
const paidRows=async(f:string)=>(await env.DB.prepare("SELECT * FROM stage_history WHERE family_id=?1 AND to_stage_key='paid' AND actor=?2 ORDER BY id").bind(f,actor).all()).results;
const eventRows=async()=>(await env.DB.prepare("SELECT id,payload_json FROM events WHERE name='family.stageChanged' AND emitted_by=?1 ORDER BY id").bind(actor).all<{id:string;payload_json:string}>()).results;
const financial=async()=>Promise.all(['invoices','invoice_lines','payments','payment_allocations'].map(async t=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results));
const snapshot=async()=>({history:(await env.DB.prepare('SELECT * FROM stage_history ORDER BY id').all()).results,stages:(await env.DB.prepare('SELECT id,stage_key,lost_reason_key,disqualify_reason_key FROM families ORDER BY id').all()).results,audit:await count('SELECT COUNT(*) AS n FROM audit_log'),events:(await env.DB.prepare('SELECT * FROM events ORDER BY id').all()).results,financial:await financial()});
beforeEach(async()=>{await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
async function invoice(f:string){
  const id=ulid();
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(id,f,at).run();return id;
}
const post=(f:string,i:string,n=1,duplicate_ack=false)=>call(frt,'POST','/api/billing/payments',{role:'admin',body:{family_id:f,amount:100,currency:'USD',paid_at:at,idempotency_key:key(n),allocations:[{invoice_id:i,amount:100}],...(duplicate_ack?{duplicate_ack:true}:{})}});
async function move(f:string,stage:StageKey){
  const reason=stage==='lost'?'price':stage==='disqualified'?'out_of_market':undefined;
  const cur=await computeStage(env.DB,f);
  const r=await req('POST','/pipeline/families/'+f+'/move','admin',{to_stage_key:stage,reason_key:reason,expected_last_history_id:cur.last_history_id});
  expect(r.status).toBe(200);
}
async function seedActive(f:string){
  const id=ulid(),cur=await computeStage(env.DB,f);
  // Future renewal fixture only; active has no producer in this slice.
  await env.DB.prepare("INSERT INTO stage_history(id,family_id,from_stage_key,to_stage_key,at,actor,prev_id,created_at,updated_at) VALUES(?1,?2,?3,'active',?4,'handler:fake.renewal',?5,?4,?4)").bind(id,f,cur.stage_key,at,cur.last_history_id).run();
  await env.DB.prepare("UPDATE families SET stage_key='active',lost_reason_key=NULL,disqualify_reason_key=NULL WHERE id=?1").bind(f).run();
}
const envelope=(familyId:string,paymentId=ulid()):EventEnvelope<'payment.recorded'>=>({id:ulid(),name:'payment.recorded',payload:{familyId,paymentId,amountMinor:100,currency:'USD'},emittedBy:'billing',at,attempts:0});
async function queue(event:EventEnvelope<'payment.recorded'|'payment.refunded'>){
  await env.DB.prepare("INSERT INTO events(id,name,payload_json,emitted_by,at,status,attempts,updated_at) VALUES(?1,?2,?3,?4,?5,'pending',0,?5)").bind(event.id,event.name,JSON.stringify(event.payload),event.emittedBy,event.at).run();
}
async function deliver(event:EventEnvelope<'payment.recorded'|'payment.refunded'>){
  await queue(event);expect(await dispatchEvent(env,frt,event.id)).toBe('done');
}
async function plan(event:EventEnvelope<'payment.recorded'>){
  const now=new Date(),tx=new TxImpl({db:env.DB,module:def,actor,now:()=>now,runtimeCommitOnly:true});
  await onPaymentRecorded(event,{env,tx,now});return tx;
}
async function markMerged(source:string,target:string){
  await env.DB.prepare('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1').bind(source,target,at).run();
}
async function merge(source:string,target:string){
  const r=await req('POST','/families/'+target+'/merge','admin',{source_family_id:source,expected_updated_at:(await cache(target))!.updated_at,source_expected_updated_at:(await cache(source))!.updated_at});
  expect(r.status).toBe(200);
}
async function anonymize(f:string){
  const r=await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:(await cache(f))!.updated_at});expect(r.status).toBe(200);
}
async function noEffect(event:EventEnvelope<'payment.recorded'>){
  const before=await snapshot();await (await plan(event)).commitByRuntime();expect(await snapshot()).toEqual(before);
}

describe('first recorded payment: real route, outbox, cache and funnel',()=>{
  it.each(['new_conversation','qualified','trial_booked','trial_attended','offer_sent','subscribed_unpaid','lost','disqualified'] as const)('moves %s to paid exactly once',async stage=>{
    const f=await family(),i=await invoice(f);
    if(stage!=='new_conversation')await move(f,stage);
    const old=await computeStage(env.DB,f),before=(await cache(f))!,n=await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='stage_history' AND action='create'");
    const r=await post(f,i);expect(r.status).toBe(200);
    const [h]=await paidRows(f);expect(await paidRows(f)).toHaveLength(1);
    expect(h).toMatchObject({family_id:f,from_stage_key:stage,to_stage_key:'paid',prev_id:old.last_history_id,actor,by_user_id:null,reason_key:null,note:null,merged_from_family_id:null});
    expect(await computeStage(env.DB,f)).toMatchObject({stage_key:'paid',last_history_id:h!.id});
    expect(await cache(f)).toMatchObject({stage_key:'paid',lost_reason_key:null,disqualify_reason_key:null,updated_at:before.updated_at});
    const changed=(await eventRows()).map(e=>JSON.parse(e.payload_json)).filter(p=>p.to==='paid');
    expect(changed).toEqual([{familyId:f,from:stage,to:'paid',at:h!.at,source:'event'}]);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='stage_history' AND action='create'")).toBe(n+1);
    expect(await funnelCounts(env.DB,from,to)).toMatchObject({converted:1,entered:{paid:1}});
    const event=await env.DB.prepare("SELECT id,status FROM events WHERE name='payment.recorded'").first<{id:string;status:string}>();
    expect(event!.status).toBe('done');
    expect(await count("SELECT COUNT(*) AS n FROM event_handlers_done WHERE event_id=?1 AND handler='pipeline.onPaymentRecorded'",event!.id)).toBe(1);
    expect((await post(f,i,2,true)).status).toBe(200);
    expect(await paidRows(f)).toEqual([h]);expect(await funnelCounts(env.DB,from,to)).toMatchObject({converted:1,entered:{paid:1}});
    const settled=await snapshot();expect(await dispatchEvent(env,frt,event!.id)).toBe('skipped');expect(await snapshot()).toEqual(settled);
  });
  it.each(['paid','active'] as const)('ignores a soft-deleted %s transition when recording a real payment',async stage=>{
    const f=await family(),i=await invoice(f);await move(f,'lost');
    const old=await computeStage(env.DB,f),deleted=ulid();
    // Insert an already-deleted historical fixture: append-only guards stay enabled.
    await env.DB.prepare("INSERT INTO stage_history(id,family_id,from_stage_key,to_stage_key,at,actor,prev_id,created_at,updated_at,deleted_at) VALUES(?1,?2,'lost',?3,?4,?5,?6,?4,?4,?4)").bind(deleted,f,stage,at,actor,old.last_history_id).run();
    const history=async()=>(await env.DB.prepare('SELECT * FROM stage_history WHERE family_id=?1 ORDER BY id').bind(f).all()).results;
    const before=await history(),auditBefore=await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='stage_history' AND action='create'");
    expect(before).toHaveLength(2);expect(before.find(h=>h.id===deleted)).toMatchObject({to_stage_key:stage,deleted_at:at,prev_id:old.last_history_id});
    expect(await computeStage(env.DB,f)).toEqual(old);
    expect(await eventRows()).toEqual([]);expect((await funnelCounts(env.DB,from,to)).converted).toBe(0);
    expect((await post(f,i)).status).toBe(200);
    const after=await history(),live=after.filter(h=>h.to_stage_key==='paid'&&h.deleted_at===null);
    expect(live).toHaveLength(1);const h=live[0]!;
    expect(h).toMatchObject({family_id:f,from_stage_key:'lost',to_stage_key:'paid',prev_id:old.last_history_id,actor,reason_key:null,by_user_id:null,note:null,merged_from_family_id:null,deleted_at:null});
    expect(after).toHaveLength(3);expect(after.filter(r=>r.id!==h.id)).toEqual(before);
    expect(await computeStage(env.DB,f)).toMatchObject({stage_key:'paid',last_history_id:h.id});
    expect(await cache(f)).toMatchObject({stage_key:'paid',lost_reason_key:null,disqualify_reason_key:null});
    const events=await eventRows();expect(events).toHaveLength(1);
    expect(JSON.parse(events[0]!.payload_json)).toEqual({familyId:f,from:'lost',to:'paid',at:h.at,source:'event'});
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='stage_history' AND action='create'")).toBe(auditBefore+1);
    expect(await funnelCounts(env.DB,from,to)).toMatchObject({converted:1,entered:{paid:1}});
    expect((await post(f,i,2,true)).status).toBe(200);
    expect(await history()).toEqual(after);expect(await eventRows()).toEqual(events);
  });
  it('a second payment after a later lost/disqualified stage cannot create another conversion',async()=>{
    for(const [index,stage] of (['lost','disqualified'] as const).entries()){
      const f=await family(index+1),i=await invoice(f);expect((await post(f,i,index*2+1)).status).toBe(200);
      await move(f,stage);const h=await paidRows(f),old=await computeStage(env.DB,f);
      expect((await post(f,i,index*2+2,true)).status).toBe(200);
      expect(await paidRows(f)).toEqual(h);expect(await computeStage(env.DB,f)).toEqual(old);expect((await cache(f))!.stage_key).toBe(stage);
      await noEffect(envelope(f));
    }
  });
  it('active-only history also suppresses paid, even after the card moves back to lost',async()=>{
    const f=await family(),i=await invoice(f);await seedActive(f);
    expect((await post(f,i)).status).toBe(200);expect(await paidRows(f)).toHaveLength(0);expect((await cache(f))!.stage_key).toBe('active');
    await move(f,'lost');await noEffect(envelope(f));
    expect((await cache(f))!.stage_key).toBe('lost');
  });
  it('refund never undoes paid; manual paid/active moves are still rejected',async()=>{
    const f=await family(),i=await invoice(f);
    for(const stage of ['paid','active']){
      const before=await snapshot(),r=await req('POST','/pipeline/families/'+f+'/move','admin',{to_stage_key:stage,expected_last_history_id:null});
      expect(r.status).toBe(400);expect(await snapshot()).toEqual(before);
    }
    expect((await post(f,i)).status).toBe(200);
    const before=await paidRows(f),old=await computeStage(env.DB,f),money=await financial(),e=envelope(f);
    await deliver({...e,name:'payment.refunded'});
    expect(await paidRows(f)).toEqual(before);expect(await computeStage(env.DB,f)).toEqual(old);expect(await financial()).toEqual(money);
  });
});

describe('canonical lineage, late events and privacy',()=>{
  it('a delayed payment on A→B→C moves only C, and replay/another descendant cannot duplicate it',async()=>{
    const a=await family(1),b=await family(2),c=await family(3);await move(c,'disqualified');
    await merge(a,b);await merge(b,c);const e=envelope(a),money=await financial();
    await deliver(e);expect(await paidRows(a)).toHaveLength(0);expect(await paidRows(b)).toHaveLength(0);expect(await paidRows(c)).toHaveLength(1);
    expect((await cache(c))!.stage_key).toBe('paid');expect(await financial()).toEqual(money);
    await noEffect(e);await noEffect(envelope(b));await noEffect(envelope(c));
    expect(await funnelCounts(env.DB,from,to)).toMatchObject({converted:1});
  });
  it('transferred history counts even when the target later becomes lost',async()=>{
    const a=await family(1),b=await family(2),i=await invoice(a);
    expect((await post(a,i)).status).toBe(200);await merge(a,b);
    const moved=await env.DB.prepare("SELECT merged_from_family_id FROM stage_history WHERE family_id=?1 AND actor=?2 AND to_stage_key='paid'").bind(b,actor).first<{merged_from_family_id:string}>();
    expect(moved!.merged_from_family_id).toBe(a);
    await move(b,'lost');await noEffect(envelope(b));await noEffect(envelope(a));
    expect(await funnelCounts(env.DB,from,to)).toMatchObject({converted:1});
  });
  it.each(['paid','active'] as const)('finds %s on an unprocessed transitive merge descendant',async stage=>{
    const a=await family(1),b=await family(2),c=await family(3);
    if(stage==='active')await seedActive(a);else expect((await post(a,await invoice(a))).status).toBe(200);
    await markMerged(a,b);await markMerged(b,c);
    await noEffect(envelope(c));await noEffect(envelope(a));
    expect(await paidRows(c)).toHaveLength(0);expect((await cache(c))!.stage_key).toBe('new_conversation');
  });
  it('missing, deleted, anonymized and merged-to-anonymized targets are no-ops',async()=>{
    const a=await family(1),b=await family(2),c=await family(3),d=await family(4);
    await markMerged(a,b);await anonymize(b);await anonymize(c);
    await env.DB.prepare('UPDATE families SET deleted_at=?2 WHERE id=?1').bind(d,at).run();
    for(const f of [ulid(),a,b,c,d])await noEffect(envelope(f));
  });
  it('a different family conversion does not suppress this family; the cache is not the decision source',async()=>{
    const a=await family(1),b=await family(2);expect((await post(a,await invoice(a))).status).toBe(200);
    await env.DB.prepare("UPDATE families SET stage_key='active' WHERE id=?1").bind(b).run();
    await deliver(envelope(b));expect(await paidRows(b)).toHaveLength(1);expect((await cache(b))!.stage_key).toBe('paid');
    expect(await funnelCounts(env.DB,from,to)).toMatchObject({converted:2});
  });
});

describe('payment handler races: guards and atomic effect',()=>{
  it('two independently planned events cannot append two paid lines',async()=>{
    const f=await family(),e=envelope(f),a=await plan(e),b=await plan(envelope(f));
    await a.commitByRuntime();const before=await snapshot();await expect(b.commitByRuntime()).rejects.toMatchObject({code:'conflict'});
    expect(await snapshot()).toEqual(before);await noEffect(e);
  });
  it('a new merged descendant already converted after planning blocks a stale paid insert',async()=>{
    const a=await family(1),b=await family(2);expect((await post(a,await invoice(a))).status).toBe(200);
    const e=envelope(b),tx=await plan(e);await markMerged(a,b);const before=await snapshot();
    await expect(tx.commitByRuntime()).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(before);await noEffect(e);
  });
  it.each(['merged','anonymized'] as const)('rechecks a family that became %s after planning',async action=>{
    const a=await family(1),b=await family(2),e=envelope(a),tx=await plan(e);
    if(action==='merged')await markMerged(a,b);else await anonymize(a);
    const before=await snapshot();await expect(tx.commitByRuntime()).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(before);
    if(action==='merged'){await deliver(e);expect(await paidRows(b)).toHaveLength(1);}else await noEffect(e);
  });
  it('failed stage event rolls back history and audit; same pending payment can retry',async()=>{
    const f=await family(),e=envelope(f),tx=await plan(e),before=await snapshot();
    await env.DB.prepare("CREATE TRIGGER test_payment_stage_fail BEFORE INSERT ON events WHEN NEW.name='family.stageChanged' BEGIN SELECT RAISE(ABORT,'test stage event failure'); END").run();
    try{await expect(tx.commitByRuntime()).rejects.toThrow(/test stage event failure/);}
    finally{await env.DB.prepare('DROP TRIGGER test_payment_stage_fail').run();}
    expect(await snapshot()).toEqual(before);await deliver(e);expect(await paidRows(f)).toHaveLength(1);expect((await cache(f))!.stage_key).toBe('paid');
  });
});

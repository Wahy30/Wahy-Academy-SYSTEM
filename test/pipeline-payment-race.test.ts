// Partial Task 9 — Billing hardening C, UNREVIEWED. Fictional fixtures only.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { dispatchEvent } from '../src/worker/outbox';
import { createCard, frt, req, resetFamilies } from './support/families-harness';
import { call, count } from './support/harness';

const at='2026-01-15T12:00:00.000Z',actor='handler:pipeline.onPaymentRecorded';
const family=async(n:number)=>(await createCard('+121255501'+String(60+n).padStart(2,'0'))).family.id;
beforeEach(async()=>{await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
async function invoice(f:string){
  const i=ulid();await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(i,f,at).run();return i;
}
const stamp=async(f:string)=>(await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(f).first<{updated_at:string}>())!.updated_at;
async function merge(source:string,target:string){
  const r=await req('POST','/families/'+target+'/merge','admin',{source_family_id:source,expected_updated_at:await stamp(target),source_expected_updated_at:await stamp(source)});expect(r.status).toBe(200);
}
const event=()=>env.DB.prepare("SELECT id,status,attempts,last_error,next_attempt_at FROM events WHERE name='payment.recorded'").first<{id:string;status:string;attempts:number;last_error:string|null;next_attempt_at:string|null}>();
const marker=(id:string)=>count("SELECT COUNT(*) AS n FROM event_handlers_done WHERE event_id=?1 AND handler='pipeline.onPaymentRecorded'",id);
const paid=async()=>(await env.DB.prepare("SELECT * FROM stage_history WHERE to_stage_key='paid' ORDER BY id").all()).results;
const changed=async()=>(await env.DB.prepare("SELECT payload_json FROM events WHERE name='family.stageChanged' AND emitted_by=?1 ORDER BY id").bind(actor).all<{payload_json:string}>()).results;
const cache=(f:string)=>env.DB.prepare('SELECT stage_key FROM families WHERE id=?1').bind(f).first<{stage_key:string}>();
const money=async()=>Promise.all(['invoices','payments','payment_allocations'].map(async t=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results));
// Interleave actual writes after mergePath has returned a candidate, before the candidate row is read.
function interleave(actions:Map<string,()=>Promise<void>>):D1Database{
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.batch=real.batch.bind(real);
  proxy.prepare=(sql:string)=>{
    const stmt=real.prepare(sql);
    if(sql!=='SELECT merged_into_id, deleted_at, anonymized_at FROM families WHERE id = ?1')return stmt;
    const wrapper=Object.create(stmt) as D1PreparedStatement;
    wrapper.bind=(...params:unknown[])=>{
      const bound=stmt.bind(...params),fake=Object.create(bound) as D1PreparedStatement;
      fake.first=(async(...args:unknown[])=>{
        const id=String(params[0]),action=actions.get(id);
        if(action){actions.delete(id);await action();}
        return (bound.first as (...a:unknown[])=>Promise<unknown>).apply(bound,args);
      }) as D1PreparedStatement['first'];
      return fake;
    };
    return wrapper;
  };return proxy;
}
const post=(f:string,i:string,db:D1Database)=>call(frt,'POST','/api/billing/payments',{role:'admin',body:{family_id:f,amount:100,currency:'USD',paid_at:at,idempotency_key:'00000000-0000-4000-8000-000000000001',allocations:[{invoice_id:i,amount:100}]},envOverride:{DB:db}});
// Audit is append-only and resetFamilies deliberately keeps earlier test rows.
const conversionAudits=async()=>(await env.DB.prepare("SELECT id,entity,entity_id,action,actor,after_json FROM audit_log WHERE entity='stage_history' AND actor=?1 AND action='create' ORDER BY id").bind(actor).all<{id:string;entity:string;entity_id:string;action:string;actor:string;after_json:string}>()).results;
async function assertPaid(target:string,baseline:Awaited<ReturnType<typeof conversionAudits>>){
  const h=await paid();expect(h).toHaveLength(1);expect(h[0]).toMatchObject({family_id:target,from_stage_key:'new_conversation',to_stage_key:'paid',prev_id:null,actor,deleted_at:null});
  expect((await cache(target))!.stage_key).toBe('paid');
  expect((await changed()).map(r=>JSON.parse(r.payload_json))).toEqual([{familyId:target,from:'new_conversation',to:'paid',at:h[0]!.at,source:'event'}]);
  const audits=await conversionAudits(),prior=new Set(baseline.map(r=>r.id));
  expect(audits.filter(r=>prior.has(r.id))).toEqual(baseline);
  const added=audits.filter(r=>!prior.has(r.id));
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({entity:'stage_history',entity_id:h[0]!.id,action:'create',actor});
  expect(JSON.parse(added[0]!.after_json)).toEqual({family_id:target,from_stage_key:'new_conversation',to_stage_key:'paid',prev_id:null});
}
describe('payment event merge resolution with real HTTP and outbox',()=>{
  it('resolves the new canonical family when merge wins the preflight read race',async()=>{
    const a=await family(1),b=await family(2),i=await invoice(a),actions=new Map([[a,()=>merge(a,b)]]),auditBefore=await conversionAudits();
    expect((await post(a,i,interleave(actions))).status).toBe(200);expect(actions.size).toBe(0);
    const e=(await event())!;expect(e).toMatchObject({status:'done',attempts:0,last_error:null});expect(await marker(e.id)).toBe(1);
    await assertPaid(b,auditBefore);expect((await cache(a))!.stage_key).toBe('new_conversation');
    expect(await count('SELECT COUNT(*) AS n FROM payments WHERE family_id=?1',b)).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM invoices WHERE family_id=?1',b)).toBe(1);
  });
  it('exhausts three local resolutions, leaves event retryable, then converts final family once',async()=>{
    const a=await family(1),b=await family(2),c=await family(3),d=await family(4),i=await invoice(a);
    const actions=new Map([[a,()=>merge(a,b)],[b,()=>merge(b,c)],[c,()=>merge(c,d)]]),auditBefore=await conversionAudits();
    expect((await post(a,i,interleave(actions))).status).toBe(200);expect(actions.size).toBe(0);
    const e=(await event())!;expect(e).toMatchObject({status:'failed',attempts:1});expect(e.last_error).toContain('payment family merge in progress; retry');
    expect(await marker(e.id)).toBe(0);expect(await paid()).toEqual([]);expect(await changed()).toEqual([]);
    expect(await conversionAudits()).toEqual(auditBefore);
    const before=await money();
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    expect(e.next_attempt_at).toEqual(expect.any(String));
    expect(await dispatchEvent(env,frt,e.id,new Date(e.next_attempt_at!))).toBe('done');
    expect(await event()).toMatchObject({status:'done',attempts:1,last_error:null});expect(await marker(e.id)).toBe(1);
    expect(await money()).toEqual(before);await assertPaid(d,auditBefore);
    expect(await dispatchEvent(env,frt,e.id)).toBe('skipped');await assertPaid(d,auditBefore);
  });
  it.each(['deleted','anonymized'] as const)('does not retry a family that becomes %s during the read',async action=>{
    const a=await family(1),i=await invoice(a);
    const actions=new Map([[a,async()=>{
      if(action==='deleted')await env.DB.prepare('UPDATE families SET deleted_at=?2 WHERE id=?1').bind(a,at).run();
      else expect((await req('POST','/families/'+a+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await stamp(a)})).status).toBe(200);
    }]]);
    expect((await post(a,i,interleave(actions))).status).toBe(200);expect(actions.size).toBe(0);
    const e=(await event())!;expect(e).toMatchObject({status:'done',attempts:0,last_error:null});expect(await marker(e.id)).toBe(1);
    expect(await paid()).toEqual([]);expect(await changed()).toEqual([]);
    expect(await count('SELECT COUNT(*) AS n FROM payments')).toBe(1);expect(await count('SELECT COUNT(*) AS n FROM payment_allocations')).toBe(1);
  });
});

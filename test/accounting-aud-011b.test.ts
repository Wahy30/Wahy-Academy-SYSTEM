// AUD-011b: tests only, fictional audit fixtures. Design agreed by engineer, ChatGPT and Main; owner unconfirmed.
// Money logic reviewed by ChatGPT only, not an independent human review.
// Finding | Current source | Acceptance (engineer reproduced baseline failures at 6acf47f; regression tests now ordinary)
// AUD-011b-B1 | audit-redaction.ts:75-87 | SQL reads at most 100 audit rows per page, keyset (at,id), no OFFSET.
// AUD-011b-B2 | audit-redaction.ts:75-123 | after interruption, committed pages are not rewritten or counted twice.
// No proposed runtime APIs are mocked. Only the existing real D1 read/batch boundary is observed/interrupted.
import { env } from 'cloudflare:test';
import { beforeAll,describe,expect,it } from 'vitest';
import { redactAudit } from '../src/worker/audit-redaction';
import { auditStatement } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
import { resetFamilies } from './support/families-harness';
const at='2026-01-15T12:00:00.000Z',now=new Date(at),timeout=120000,entity='payment_requests';
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const request=(id:string)=>({targets:[{entity,entityId:id}],fields:['reason_note'],reason:'erasure_request',actor:'user:u_admin' as const,userId:'u_admin',now});
type AuditRow={id:string;actor:string;user_id:string|null;entity:string;entity_id:string;action:string;at:string;request_id:string|null;before_json:string|null;after_json:string|null;redaction_id:string|null;redacted_at:string|null};
type Read={sql:string;size:number};
const auditRows=async(id:string)=>(await stmt('SELECT id,actor,user_id,entity,entity_id,action,at,request_id,before_json,after_json,redaction_id,redacted_at FROM audit_log WHERE entity=?1 AND entity_id=?2 ORDER BY at,id',entity,id).all<AuditRow>()).results;
const permits=async(id:string)=>(await stmt('SELECT status,rows_redacted FROM audit_redactions WHERE EXISTS(SELECT 1 FROM json_each(targets_json) WHERE value=?1) ORDER BY id',entity+':'+id).all<{status:string;rows_redacted:number}>()).results;
beforeAll(async()=>{await resetFamilies();},timeout);
async function seed(id:string,n:number,stamp=at){
  // Historical audit-only fixture, like test/audit-redaction.test.ts; entity_id is an opaque synthetic reference.
  // All rows share an exact timestamp to require the id tie-breaker at page boundaries.
  for(let offset=0;offset<n;offset+=50){
    const batch:D1PreparedStatement[]=[];
    for(let k=offset;k<Math.min(n,offset+50);k++)batch.push(auditStatement(env.DB,{actor:'user:u_admin',userId:'u_admin',requestId:null,at:stamp,entity,entityId:id,action:'update',before:{reason_note:'Fake before '+k,amount:k+1},after:{reason_note:'Fake after '+k,amount:k+1}}));
    await env.DB.batch(batch);
  }
}
function observe(failBatch=0){
  const real=env.DB,reads:Read[]=[];let batches=0;
  function watch(s:D1PreparedStatement,sql:string):D1PreparedStatement{
    return new Proxy(s,{get(target,k){
      if(k==='bind')return (...args:unknown[])=>watch(target.bind(...args),sql);
      if(k==='all')return async()=>{const r=await target.all();reads.push({sql,size:r.results.length});return r;};
      const v=Reflect.get(target,k,target);return typeof v==='function'?v.bind(target):v;
    }});
  }
  const db=new Proxy(real,{get(target,k){
    if(k==='prepare')return (sql:string)=>{const s=target.prepare(sql);return /^\s*SELECT\b/i.test(sql)&&/\bFROM\s+audit_log\b/i.test(sql)&&/\bbefore_json\b/i.test(sql)&&/\bafter_json\b/i.test(sql)?watch(s,sql):s;};
    if(k==='batch')return async <T=unknown>(statements:D1PreparedStatement[]):Promise<D1Result<T>[]>=>{if(++batches===failBatch)throw Error('fictional AUD-011b interruption');return real.batch<T>(statements);};
    const v=Reflect.get(target,k,target);return typeof v==='function'?v.bind(target):v;
  }});
  return {db,reads};
}
function exactErasure(before:AuditRow[],after:AuditRow[],n:number){
  expect(before).toHaveLength(n);expect(after).toHaveLength(n);
  expect(after.map(r=>r.id)).toEqual(before.map(r=>r.id));
  expect(after.map(r=>({id:r.id,actor:r.actor,user_id:r.user_id,entity:r.entity,entity_id:r.entity_id,action:r.action,at:r.at,request_id:r.request_id}))).toEqual(before.map(r=>({id:r.id,actor:r.actor,user_id:r.user_id,entity:r.entity,entity_id:r.entity_id,action:r.action,at:r.at,request_id:r.request_id})));
  for(const key of ['before_json','after_json'] as const){
    expect(after.map(r=>JSON.parse(r[key]!))).toEqual(before.map(r=>({...JSON.parse(r[key]!),reason_note:'[REDACTED]'})));
  }
  expect(after.filter(r=>r.redaction_id!==null&&r.redacted_at!==null)).toHaveLength(n);
  expect(after.filter(r=>/Fake before|Fake after/.test((r.before_json??'')+(r.after_json??'')))).toHaveLength(0);
}
for(const n of [0,1,100,101,500,501,1001])describe('AUD-011b B1 — '+n+' audit rows on one target',()=>{
  let id:string,other:string,before:AuditRow[],after:AuditRow[],unrelated:AuditRow[],observed:ReturnType<typeof observe>,result:Awaited<ReturnType<typeof redactAudit>>;
  // Exercise the actual helper and D1 before checking the regression assertions.
  beforeAll(async()=>{
    id=ulid();other=ulid();await seed(id,n);await seed(other,1);
    before=await auditRows(id);unrelated=await auditRows(other);observed=observe();
    result=await redactAudit(observed.db,request(id));after=await auditRows(id);
  },timeout);
  it('erases exactly '+n+' rows, zero remaining personal values, preserves financial facts and unrelated target',async()=>{
    expect(result.rows).toBe(n);exactErasure(before,after,n);expect(await auditRows(other)).toEqual(unrelated);
    const p=await permits(id);expect(p.length).toBeGreaterThan(0);expect(p.every(x=>x.status==='closed')).toBe(true);expect(p.reduce((sum,x)=>sum+x.rows_redacted,0)).toBe(n);
    expect(observed.reads.length).toBeGreaterThan(0);
    if(n<=100)expect(Math.max(...observed.reads.map(r=>r.size))).toBeLessThanOrEqual(100);
  },timeout);
  if(n>100)it('AUD-011b-B1: actual audit SELECT pages stay <=100 with keyset, no OFFSET',()=>{
    expect(observed.reads.length).toBeGreaterThan(0);
    expect(observed.reads.map(r=>r.size),'unbounded audit-row read at baseline').not.toContain(n);
    expect(Math.max(...observed.reads.map(r=>r.size))).toBeLessThanOrEqual(100);
    expect(observed.reads.every(r=>/\bLIMIT\b/i.test(r.sql)&&!/\bOFFSET\b/i.test(r.sql))).toBe(true);
    expect(observed.reads.some(r=>/\bat\b/i.test(r.sql)&&/\bid\b/i.test(r.sql)&&/>/.test(r.sql))).toBe(true);
  });
});
describe('AUD-011b B2 — interruption after two committed pages',()=>{
  let id:string,before:AuditRow[],partial:AuditRow[],after:AuditRow[],initialPermits:Awaited<ReturnType<typeof permits>>,finalPermits:Awaited<ReturnType<typeof permits>>,other:string,unrelated:AuditRow[];
  const n=501,committed=200;
  beforeAll(async()=>{
    id=ulid();other=ulid();await seed(id,n);await seed(other,1);
    before=await auditRows(id);unrelated=await auditRows(other);
    await expect(redactAudit(observe(3).db,request(id))).rejects.toThrow(/fictional AUD-011b interruption/);
    partial=await auditRows(id);initialPermits=await permits(id);
    // Fresh wrapper/request objects simulate restarting the call; no test-maintained cursor.
    await redactAudit(observe().db,request(id));after=await auditRows(id);finalPermits=await permits(id);
  },timeout);
  it('retains exactly 200 committed rows, 301 untouched on interruption, then erases all 501',async()=>{
    expect(partial).toHaveLength(n);exactErasure(before.slice(0,committed),partial.slice(0,committed),committed);
    expect(partial.slice(committed)).toEqual(before.slice(committed));expect(initialPermits.every(p=>p.status==='closed')).toBe(true);
    expect(initialPermits.reduce((sum,p)=>sum+p.rows_redacted,0)).toBe(committed);
    exactErasure(before,after,n);expect(finalPermits.every(p=>p.status==='closed')).toBe(true);expect(await auditRows(other)).toEqual(unrelated);
  },timeout);
  it('AUD-011b-B2: retry does not rewrite committed pages or count progress twice',()=>{
    expect({committedPermits:after.slice(0,committed).map(r=>r.redaction_id),totalProcessed:finalPermits.reduce((sum,p)=>sum+p.rows_redacted,0)},'retry must resume from committed progress').toEqual({committedPermits:partial.slice(0,committed).map(r=>r.redaction_id),totalProcessed:n});
  });
});
it('AUD-011b B2: a late row behind the durable cursor is not skipped on retry',async()=>{
  const id=ulid();await seed(id,101);
  const original=await auditRows(id);
  await expect(redactAudit(observe(2).db,request(id))).rejects.toThrow(/fictional AUD-011b interruption/);
  const partial=await auditRows(id);
  exactErasure(original.slice(0,100),partial.slice(0,100),100);
  expect(partial.slice(100)).toEqual(original.slice(100));
  await seed(id,1,'2026-01-14T12:00:00.000Z');
  const late=(await auditRows(id))[0]!;
  const resumed=await redactAudit(observe().db,request(id)),after=await auditRows(id);
  expect(resumed.rows).toBe(2);exactErasure([late,...original],after,102);
  expect(after.slice(1,101)).toEqual(partial.slice(0,100));
  expect((await permits(id)).reduce((sum,p)=>sum+p.rows_redacted,0)).toBe(102);
},timeout);
// B6: retain test/accounting-review-3-invariants.test.ts R3-04 unchanged; run it alongside this suite.

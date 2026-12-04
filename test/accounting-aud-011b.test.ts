// AUD-011b: tests only, fictional audit fixtures. Design agreed by engineer, ChatGPT and Main; owner unconfirmed.
// Money logic reviewed by ChatGPT only, not an independent human review.
// Finding | Current source | Acceptance (engineer reproduced baseline failures at 6acf47f; regression tests now ordinary)
// AUD-011b-B1 | audit-redaction.ts:75-87 | SQL reads at most 100 audit rows per page, keyset (at,id), no OFFSET.
// AUD-011b-B2 | audit-redaction.ts:75-123 | after interruption, committed pages are not rewritten or counted twice.
// No proposed runtime APIs are mocked. Only the existing real D1 read/batch boundary is observed/interrupted.
import { env } from 'cloudflare:test';
import { beforeAll,describe,expect,it } from 'vitest';
import { redactAudit } from '../src/worker/audit-redaction';
import { auditStatement,TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { onFamilyAnonymized } from '../src/modules/billing/handlers';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-01-15T12:00:00.000Z',now=new Date(at),timeout=120000,entity='payment_requests';
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const request=(id:string)=>({targets:[{entity,entityId:id}],fields:['reason_note'],reason:'erasure_request',actor:'user:u_admin' as const,userId:'u_admin',now});
type AuditRow={id:string;actor:string;user_id:string|null;entity:string;entity_id:string;action:string;at:string;request_id:string|null;before_json:string|null;after_json:string|null;redaction_id:string|null;redacted_at:string|null};
type Read={sql:string;size:number;args:unknown[];keys:{at:string;id:string}[]};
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
  function watch(s:D1PreparedStatement,sql:string,args:unknown[]=[]):D1PreparedStatement{
    return new Proxy(s,{get(target,k){
      if(k==='bind')return (...values:unknown[])=>watch(target.bind(...values),sql,values);
      if(k==='all')return async()=>{const r=await target.all<{at:string;id:string}>();reads.push({sql,size:r.results.length,args,keys:r.results.map(x=>({at:x.at,id:x.id}))});return r;};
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
    // A real composite WHERE predicate, not ORDER BY plus a stray greater-than token.
    const keyset=/\bWHERE\b[\s\S]*\(\s*(?:\w+\.)?at\s*,\s*(?:\w+\.)?id\s*\)\s*>\s*\(\s*\?2\s*,\s*\?3\s*\)/i;
    expect(observed.reads.every(r=>keyset.test(r.sql))).toBe(true);
    expect(observed.reads[0]!.args.slice(1,3)).toEqual([null,null]);
    for(let k=1;k<observed.reads.length;k++){
      const previous=observed.reads[k-1]!.keys.at(-1)!;
      expect(observed.reads[k]!.args.slice(1,3)).toEqual([previous.at,previous.id]);
    }
    expect(observed.reads.flatMap(r=>r.keys)).toEqual(before.map(r=>({at:r.at,id:r.id})));
  });
});
describe('AUD-011b B2 — interruption after two committed pages',()=>{
  let id:string,before:AuditRow[],partial:AuditRow[],after:AuditRow[],initialPermits:Awaited<ReturnType<typeof permits>>,finalPermits:Awaited<ReturnType<typeof permits>>,other:string,unrelated:AuditRow[];
  const n=501,committed=200;let resumedRows:number;
  beforeAll(async()=>{
    id=ulid();other=ulid();await seed(id,n);await seed(other,1);
    before=await auditRows(id);unrelated=await auditRows(other);
    await expect(redactAudit(observe(3).db,request(id))).rejects.toThrow(/fictional AUD-011b interruption/);
    partial=await auditRows(id);initialPermits=await permits(id);
    // Fresh wrapper/request objects simulate restarting the call; no test-maintained cursor.
    resumedRows=(await redactAudit(observe().db,request(id))).rows;after=await auditRows(id);finalPermits=await permits(id);
  },timeout);
  it('retains exactly 200 committed rows, 301 untouched on interruption, then erases all 501',async()=>{
    expect(partial).toHaveLength(n);exactErasure(before.slice(0,committed),partial.slice(0,committed),committed);
    expect(partial.slice(committed)).toEqual(before.slice(committed));expect(initialPermits.every(p=>p.status==='closed')).toBe(true);
    expect(initialPermits.reduce((sum,p)=>sum+p.rows_redacted,0)).toBe(committed);
    exactErasure(before,after,n);expect(finalPermits.every(p=>p.status==='closed')).toBe(true);expect(await auditRows(other)).toEqual(unrelated);
  },timeout);
  it('AUD-011b-B2: retry preserves every previously committed permit',()=>{
    expect(after.slice(0,committed).map(r=>r.redaction_id),'retry must retain committed permits').toEqual(partial.slice(0,committed).map(r=>r.redaction_id));
  });
  it('AUD-011b-B2: retry counts only the remaining 301 rows and lifetime progress is 501',()=>{
    expect(resumedRows,'newly processed rows').toBe(n-committed);
    expect(finalPermits.reduce((sum,p)=>sum+p.rows_redacted,0),'no double-counted committed progress').toBe(n);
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

// B3 acceptance (audit-redaction.ts:90-120, 132-151): two overlapping identical requests
// may produce a retryable stale-page conflict, but exactly N rows are changed/count once,
// every original audit row survives, and a fresh retry does not rewrite a committed permit.
it('AUD-011b B3 concurrent same-target redactors preserve all 201 rows and count each once',async()=>{
  const id=ulid(),other=ulid(),n=201;await seed(id,n);await seed(other,1);
  const original=await auditRows(id),unrelated=await auditRows(other);
  const real=env.DB,stale=Object.create(real) as D1Database;stale.prepare=real.prepare.bind(real);
  let winner:Awaited<ReturnType<typeof redactAudit>>|undefined,committed:AuditRow[]|undefined,ran=false;
  stale.batch=async <T=unknown>(statements:D1PreparedStatement[]):Promise<D1Result<T>[]>=>{
    if(!ran){ran=true;winner=await redactAudit(real,request(id));committed=await auditRows(id);}
    return real.batch<T>(statements);
  };
  // First invocation is still in flight, with a page already read, when the second commits.
  await expect(redactAudit(stale,request(id))).rejects.toThrow(/NOT NULL constraint failed: tx_guards/);
  expect(ran).toBe(true);expect(winner?.rows).toBe(n);expect(await auditRows(id)).toEqual(committed);
  const resumed=await redactAudit(real,request(id)),after=await auditRows(id);
  expect(resumed.rows).toBe(0);exactErasure(original,after,n);expect(after).toEqual(committed);
  const ps=await permits(id);expect(ps.every(x=>x.status==='closed')).toBe(true);expect(ps.reduce((sum,x)=>sum+x.rows_redacted,0)).toBe(n);
  expect(await auditRows(other)).toEqual(unrelated);
},timeout);

// B4 acceptance (billing/handlers.ts:8-20,46-52): a delayed merge lineage change behind
// the outer target cursor during inner audit paging must invalidate the source-write batch.
// Until retry, no source note is cleared. Retry covers all descendants, retains prior
// permits without rewriting rows, and preserves financial/decision facts.
// The raw lineage mutation below is a fictional delayed-merge fixture, matching AUD-011;
// it does not assert that the public merge route permits merging an anonymized card.
it('AUD-011b B4 merge lineage changes between audit pages; stale clear rejects and retry erases both families',async()=>{
  const f=(await createCard('+12025550179')).family.id,g=(await createCard('+12025550180')).family.id;
  const [lateId,currentId]=[ulid(),ulid()].sort();const hash=()=>crypto.randomUUID().replace(/-/g,'').repeat(2);
  async function note(familyId:string,id:string,n:number){
    const i=ulid();
    await stmt("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-01','USD',1000,0,1000,'open',?3,?3,'user:u_admin')",i,familyId,at).run();
    await env.DB.batch([
      stmt("INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,status,created_at,created_by,updated_at) VALUES(?1,?2,1,'USD',?3,?4,?4,'pending',?3,'user:u_sales',?3)",id,familyId,at,hash()),
      stmt("INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,'USD',1,?4,'user:u_sales',?4)",ulid(),id,i,at),
      stmt("UPDATE payment_requests SET status='rejected',decided_by='user:u_admin',decided_at=?2,reason_code='other',reason_note='Fake source note',updated_at=?2 WHERE id=?1",id,at),
    ]);await seed(id,n);
  }
  await note(f,currentId,101);await note(g,lateId,1);
  await stmt("UPDATE families SET parent_name=NULL,email=NULL,portal_auth_version=portal_auth_version+1,state_city=NULL,notes=NULL,next_step='[REDACTED]',priority_suggested_reason=NULL,contact_opt_out=1,contact_opt_out_at=?2,anonymized_at=?2,updated_at=?2 WHERE id=?1",f,at).run();
  const current=await auditRows(currentId),late=await auditRows(lateId);
  const notes=()=>stmt('SELECT id,reason_note FROM payment_requests WHERE id IN (?1,?2) ORDER BY id',currentId,lateId).all().then(r=>r.results);
  const facts=()=>Promise.all([
    stmt('SELECT id,family_id,amount,currency,paid_at,status,decided_at,decided_by,reason_code,confirmed_payment_id FROM payment_requests WHERE id IN (?1,?2) ORDER BY id',currentId,lateId).all().then(r=>r.results),
    stmt('SELECT * FROM payment_request_allocations WHERE request_id IN (?1,?2) ORDER BY id',currentId,lateId).all().then(r=>r.results),
    stmt('SELECT * FROM invoices WHERE family_id IN (?1,?2) ORDER BY id',f,g).all().then(r=>r.results),
  ]);
  const originalFacts=await facts(),originalNotes=await notes(),event={id:ulid(),name:'family.anonymized' as const,payload:{familyId:f},emittedBy:'user:u_owner' as const,at,attempts:0};
  async function plan(db:D1Database){
    const tx=new TxImpl({db,module:def,actor:'handler:billing.onFamilyAnonymized',now:()=>now,runtimeCommitOnly:true});
    await onFamilyAnonymized(event,{env:{...env,DB:db},tx,now});return tx;
  }
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let pages=0;
  proxy.batch=async <T=unknown>(statements:D1PreparedStatement[]):Promise<D1Result<T>[]>=>{
    const result=await real.batch<T>(statements);
    if(++pages===1){
      const partial=await auditRows(currentId);exactErasure(current.slice(0,100),partial.slice(0,100),100);expect(partial.slice(100)).toEqual(current.slice(100));
      await stmt('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',g,f,at).run();
    }
    return result;
  };
  const stale=await plan(proxy);expect(pages).toBe(2);
  const committed=await auditRows(currentId);exactErasure(current,committed,101);expect(await auditRows(lateId)).toEqual(late);
  await expect(stale.commitByRuntime()).rejects.toMatchObject({code:'conflict'});
  expect(await notes()).toEqual(originalNotes);expect(await facts()).toEqual(originalFacts);
  await (await plan(real)).commitByRuntime();
  expect(await notes()).toEqual([{id:lateId,reason_note:null},{id:currentId,reason_note:null}]);expect(await facts()).toEqual(originalFacts);
  expect(await auditRows(currentId)).toEqual(committed);exactErasure(late,await auditRows(lateId),1);
  // The retry's scope includes both targets, so count shared permits only once.
  const scopedPermits=(await stmt("SELECT status,rows_redacted FROM audit_redactions WHERE EXISTS(SELECT 1 FROM json_each(targets_json) WHERE value IN (?1,?2))",entity+':'+currentId,entity+':'+lateId).all<{status:string;rows_redacted:number}>()).results;
  expect(scopedPermits.every(x=>x.status==='closed')).toBe(true);
  expect(scopedPermits.reduce((sum,x)=>sum+x.rows_redacted,0)).toBe(102);
  expect((await permits(lateId)).reduce((sum,x)=>sum+x.rows_redacted,0)).toBe(1);
},timeout);

// Completion cost and index acceptance: a fully completed, same-field replay must not
// materialize the whole scope's snapshots merely to check completion. A field-aware
// completion proof is required; redacted_at alone does not prove coverage of other fields.
// B7a: engineer reproduced the full JSON replay read at 44f61b1; now a regression test.
describe('AUD-011b B7 — completion verification and target lookup',()=>{
  let id:string,other:string,observed:ReturnType<typeof observe>,initial:ReturnType<typeof observe>,before:AuditRow[],result:Awaited<ReturnType<typeof redactAudit>>,actualPlan:string[];
  beforeAll(async()=>{
    id=ulid();other=ulid();await seed(id,201);await seed(other,1);
    initial=observe();await redactAudit(initial.db,request(id));before=await auditRows(id);
    observed=observe();result=await redactAudit(observed.db,request(id));
    const read=initial.reads[0]!;
    actualPlan=(await stmt('EXPLAIN QUERY PLAN '+read.sql,...read.args).all<{detail:string}>()).results.map(x=>x.detail);
  },timeout);
  it('completed same-scope replay leaves all existing permits and rows untouched',async()=>{
    expect(result.rows).toBe(0);expect(await auditRows(id)).toEqual(before);
    expect((await permits(id)).reduce((sum,p)=>sum+p.rows_redacted,0)).toBe(201);
  });
  it('AUD-011b-B7a: completed replay does not fetch already verified JSON snapshots',()=>{
    expect(observed.reads.reduce((sum,r)=>sum+r.size,0),'full JSON replay verification').toBe(0);
  });
  // B7b: engineer reproduced the concatenated-scope index miss at 44f61b1; now a regression test.
  it('AUD-011b-B7b: actual helper lookup seeks the entity/entity_id index',()=>{
    expect(actualPlan.some(x=>/SEARCH\b.*\bidx_audit_entity\b.*entity=\?.*entity_id=\?/i.test(x)),actualPlan.join(' | ')).toBe(true);
  });
  it('D1 candidate row-value IN preserves exact pairs and uses the existing entity index',async()=>{
    // Cross-pair decoy: matching entity_id alone must not include another entity.
    await auditStatement(env.DB,{actor:'user:u_admin',userId:'u_admin',requestId:null,at,entity:'families',entityId:id,action:'update',after:{notes:'Fake unrelated note'}}).run();
    const candidate="SELECT a.id,a.at FROM audit_log a WHERE (a.entity,a.entity_id) IN (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?1)) AND (?2 IS NULL OR (a.at,a.id)>(?2,?3)) ORDER BY a.at,a.id LIMIT 100";
    const pairs=JSON.stringify([[entity,id],[entity,other]]);
    const expected=[...before,...await auditRows(other)].sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:a.id<b.id?-1:a.id>b.id?1:0).map(x=>({id:x.id,at:x.at}));
    const plan=(await stmt('EXPLAIN QUERY PLAN '+candidate,pairs,null,null).all<{detail:string}>()).results.map(x=>x.detail);
    expect(plan.some(x=>/SEARCH\b.*\bidx_audit_entity\b.*entity=\?.*entity_id=\?/i.test(x)),plan.join(' | ')).toBe(true);
    const first=(await stmt(candidate,pairs,null,null).all<{id:string;at:string}>()).results,last=first.at(-1)!;
    expect(first).toEqual(expected.slice(0,100));
    expect((await stmt(candidate,pairs,last.at,last.id).all<{id:string;at:string}>()).results).toEqual(expected.slice(100,200));
  },timeout);
});

// Field-specific completion: a previous narrow permit cannot hide work for a broader
// request. The broader permit proves the narrow subset, so replay fetches no snapshots.
it('AUD-011b B7a field coverage prevents skipping an additional personal field',async()=>{
  const id=ulid();
  await auditStatement(env.DB,{actor:'user:u_admin',userId:'u_admin',requestId:null,at,entity,entityId:id,action:'update',before:{reason_note:'Fake first',notes:'Fake second',amount:7},after:{reason_note:'Fake first after',notes:'Fake second after',amount:7}}).run();
  const narrow=await redactAudit(env.DB,request(id));expect(narrow.rows).toBe(1);
  const partial=(await auditRows(id))[0]!;
  expect(JSON.parse(partial.after_json!)).toEqual({reason_note:'[REDACTED]',notes:'Fake second after',amount:7});
  const wide={...request(id),fields:['reason_note','notes']},expanded=await redactAudit(env.DB,wide);
  expect(expanded.rows).toBe(1);
  const done=(await auditRows(id))[0]!;
  expect(JSON.parse(done.before_json!)).toEqual({reason_note:'[REDACTED]',notes:'[REDACTED]',amount:7});
  expect(JSON.parse(done.after_json!)).toEqual({reason_note:'[REDACTED]',notes:'[REDACTED]',amount:7});
  const replay=observe();
  expect((await redactAudit(replay.db,request(id))).rows).toBe(0);
  expect(replay.reads.reduce((sum,r)=>sum+r.size,0)).toBe(0);
  expect(await auditRows(id)).toEqual([done]);
},timeout);

// The old trigger permits an unchanged snapshot under an open permit. A raw closed permit
// without the actual helper receipt must not be treated as completed merely from its metadata.
it('AUD-011b B7a unreceipted closed permit does not prove field erasure',async()=>{
  const id=ulid();await seed(id,1);const original=await auditRows(id),permit=ulid();
  await env.DB.batch([
    stmt("INSERT INTO audit_redactions(id,targets_json,fields_json,reason,requested_by,status,created_at,updated_at) VALUES(?1,?2,?3,'erasure_request','user:u_admin','open',?4,?4)",permit,JSON.stringify([entity+':'+id]),JSON.stringify(['reason_note']),at),
    stmt('UPDATE audit_log SET redaction_id=?2,redacted_at=?3 WHERE id=?1',original[0]!.id,permit,at),
    stmt("UPDATE audit_redactions SET status='closed',rows_redacted=1 WHERE id=?1",permit)
  ]);
  expect(JSON.parse((await auditRows(id))[0]!.after_json!).reason_note).toBe('Fake after 0');
  expect((await redactAudit(env.DB,request(id))).rows).toBe(1);
  exactErasure(original,await auditRows(id),1);
  expect((await auditRows(id))[0]!.redaction_id).not.toBe(permit);
},timeout);

// A late row behind the cursor during the live run requires a pending-only rescan,
// with no reread or rewrite of rows already covered by the first committed pages.
it('AUD-011b B7a final pending check covers a late insert behind the live cursor',async()=>{
  const id=ulid();await seed(id,101);const original=await auditRows(id);
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let batches=0,committed:AuditRow[]=[];
  proxy.batch=async <T=unknown>(statements:D1PreparedStatement[]):Promise<D1Result<T>[]>=>{
    const result=await real.batch<T>(statements);
    if(++batches===2){committed=await auditRows(id);await seed(id,1,'2026-01-14T12:00:00.000Z');}
    return result;
  };
  const observed=observe(); // Clean replay below uses the actual D1 observation wrapper.
  const result=await redactAudit(proxy,request(id));expect(result.rows).toBe(102);
  const after=await auditRows(id);
  expect(after).toHaveLength(102);expect(after.slice(1)).toEqual(committed);
  exactErasure(original,after.slice(1),101);
  expect(JSON.parse(after[0]!.after_json!).reason_note).toBe('[REDACTED]');
  expect((await permits(id)).reduce((sum,p)=>sum+p.rows_redacted,0)).toBe(102);
  expect((await redactAudit(observed.db,request(id))).rows).toBe(0);
  expect(observed.reads.reduce((sum,r)=>sum+r.size,0)).toBe(0);
},timeout);

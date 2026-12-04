// AUD-011 — bounded privacy target reads, real audit redaction and retry. Fictional data only.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import { TxImpl,auditStatement } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { onFamilyAnonymized,onFamilyMerged } from '../src/modules/billing/handlers';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-11-15T12:00:00.000Z',now=new Date(at),timeout=120000;
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const hash=()=>crypto.randomUUID().replace(/-/g,'').repeat(2);
async function count(sql:string,...args:unknown[]){const r=await stmt(sql,...args).first<{n:number}>();if(!r)throw Error('missing count');return r.n;}
let phone=190;
async function family(){return (await createCard('+1202555'+String(++phone).padStart(4,'0'))).family.id;}
async function invoice(f:string){const id=ulid();await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-01','USD',1000,0,1000,'open',?3,?3,'user:u_admin')",id,f,at);return id;}
async function seed(f:string,i:string,n:number){
  for(let start=0;start<n;start+=8){const batch:D1PreparedStatement[]=[];
    for(let k=start;k<Math.min(start+8,n);k++){const r=ulid();batch.push(
      stmt("INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,status,created_at,created_by,updated_at) VALUES(?1,?2,1,'USD',?3,?4,?4,'pending',?3,'user:u_sales',?3)",r,f,at,hash()),
      stmt("INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,'USD',1,?4,'user:u_sales',?4)",ulid(),r,i,at),
      stmt("UPDATE payment_requests SET status='rejected',decided_by='user:u_admin',decided_at=?2,reason_code='other',reason_note='Fictional QA note',updated_at=?2 WHERE id=?1",r,at),
      auditStatement(env.DB,{actor:'user:u_admin',userId:'u_admin',requestId:null,at,entity:'payment_requests',entityId:r,action:'reject',after:{reason_note:'Fictional QA note',amount:1}}));
    }await env.DB.batch(batch);
  }
}
const merge=(source:string,target:string)=>run('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',source,target,at);
const erase=(f:string)=>run("UPDATE families SET parent_name=NULL,email=NULL,portal_auth_version=portal_auth_version+1,state_city=NULL,notes=NULL,next_step='[REDACTED]',priority_suggested_reason=NULL,contact_opt_out=1,contact_opt_out_at=?2,anonymized_at=?2,updated_at=?2 WHERE id=?1",f,at);
const remaining=()=>count('SELECT COUNT(*) AS n FROM payment_requests WHERE reason_note IS NOT NULL');
const auditRemaining=()=>count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='payment_requests' AND json_extract(after_json,'$.reason_note')='Fictional QA note'");
const financialFacts=()=>Promise.all(['invoices','payments','payment_allocations','payment_request_allocations'].map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
const requestFacts=async()=>(await stmt('SELECT id,amount,currency,paid_at,status,decided_at,decided_by,reason_code,confirmed_payment_id FROM payment_requests ORDER BY id').all()).results;
function observeReads(match:(sql:string)=>boolean){
  const reads:{sql:string;size:number}[]=[],db=env.DB;
  function watch(s:D1PreparedStatement,sql:string):D1PreparedStatement{
    return new Proxy(s,{get(target,k){
      if(k==='bind')return (...args:unknown[])=>watch(target.bind(...args),sql);
      if(k==='all')return async()=>{const r=await target.all();reads.push({sql,size:r.results.length});return r;};
      const v=Reflect.get(target,k,target);return typeof v==='function'?v.bind(target):v;
    }});
  }
  const wrapped=new Proxy(db,{get(target,k){if(k==='prepare')return (sql:string)=>{const s=target.prepare(sql);return match(sql)?watch(s,sql):s;};const v=Reflect.get(target,k,target);return typeof v==='function'?v.bind(target):v;}});
  return {db:wrapped,reads};
}

async function plan(f:string,db=env.DB){
  const tx=new TxImpl({db,module:def,actor:'handler:billing.onFamilyAnonymized',now:()=>now,runtimeCommitOnly:true});
  await onFamilyAnonymized({id:ulid(),name:'family.anonymized',payload:{familyId:f},emittedBy:'user:u_owner',at,attempts:0},{env:{...env,DB:db},tx,now});return tx;
}
it('AUD-011 erases 501 notes and actual audit fields in bounded pages, retrying an interrupted redaction',async()=>{
  await resetFamilies();const f=await family(),g=await family();await seed(f,await invoice(f),500);await seed(g,await invoice(g),1);await merge(g,f);
  expect(await remaining()).toBe(501);expect(await auditRemaining()).toBe(501);
  await expect(plan(f)).rejects.toMatchObject({code:'conflict'});expect(await remaining()).toBe(501);
  await erase(f);const facts=await financialFacts(),requests=await requestFacts();
  const real=env.DB,interrupted=Object.create(real) as D1Database;interrupted.prepare=real.prepare.bind(real);let batches=0;
  interrupted.batch=async stmts=>{if(++batches===2)throw Error('fictional redaction interruption');return real.batch(stmts);};
  await expect(plan(f,interrupted)).rejects.toThrow(/fictional redaction interruption/);
  expect(await remaining()).toBe(501);expect(await auditRemaining()).toBe(401);
  const observed=observeReads(sql=>/SELECT\s+id\s+FROM\s+payment_requests\b/i.test(sql)&&/reason_note\s+IS\s+NOT\s+NULL/i.test(sql));
  await (await plan(f,observed.db)).commitByRuntime();
  expect(observed.reads.length).toBeGreaterThan(5);
  for(const r of observed.reads)expect(r.size<=100&&/LIMIT 100/i.test(r.sql)).toBe(true);
  expect(await remaining()).toBe(0);expect(await auditRemaining()).toBe(0);
  expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='payment_requests' AND json_extract(after_json,'$.reason_note')='[REDACTED]' AND json_extract(after_json,'$.amount')=1")).toBe(501);
  expect(await financialFacts()).toEqual(facts);expect(await requestFacts()).toEqual(requests);
  await (await plan(f)).commitByRuntime();expect(await remaining()).toBe(0);
  // A late source merges into an erased target after planning. The old plan must not clear unredacted audit.
  const late=await family(),last=await family();await seed(late,await invoice(late),1);await seed(last,await invoice(last),1);
  await merge(late,f);const pending=await plan(f);await merge(last,f);
  await expect(pending.commitByRuntime()).rejects.toMatchObject({code:'conflict'});
  expect(await remaining()).toBe(2);expect(await auditRemaining()).toBe(1);
  const tx=new TxImpl({db:env.DB,module:def,actor:'handler:billing.onFamilyMerged',now:()=>now,runtimeCommitOnly:true});
  await onFamilyMerged({id:ulid(),name:'family.merged',payload:{sourceFamilyId:last,targetFamilyId:f},emittedBy:'user:u_owner',at,attempts:0},{env,tx,now});await tx.commitByRuntime();
  await (await plan(f)).commitByRuntime();expect(await remaining()).toBe(0);expect(await auditRemaining()).toBe(0);
},timeout);

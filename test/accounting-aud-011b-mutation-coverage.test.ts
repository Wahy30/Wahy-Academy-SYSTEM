// Independent mutation review on fcc8da6; isolated fictional D1 tests.
// No existing tests, production triggers, permissions or helper code modified.
// A01 detects removal of the actual final hasPending retry branch; insertion occurs
// after the first existence check has read false, before the helper's final check.
// A02-A04 execute the actual captured completion SELECT on isolated CTE metadata,
// never inserting forged permits or receipts into actual audit tables. Each tests
// one contradictory metadata field, with all other evidence present.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import { redactAudit } from '../src/worker/audit-redaction';
import { auditStatement } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
const at='2026-01-15T12:00:00.000Z',entity='payment_requests',timeout=120000;
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const request=(id:string)=>({targets:[{entity,entityId:id}],fields:['reason_note'],reason:'erasure_request',actor:'user:u_admin' as const,userId:null,now:new Date(at)});
const pendingQuery=(sql:string)=>/^\s*SELECT\s+1\s+FROM\s+audit_log\b/i.test(sql)&&/\bLIMIT\s+1\b/i.test(sql);
it('A01 final pending check rejects a row arriving after the first empty check, then retry scrubs it',async()=>{
  const id=ulid(),real=env.DB,probe=Object.create(real) as D1Database;
  const row=()=>stmt('SELECT id,after_json,redaction_id,redacted_at FROM audit_log WHERE entity=?1 AND entity_id=?2',entity,id).first<{id:string;after_json:string;redaction_id:string|null;redacted_at:string|null}>();
  let checks=0,inserted=false;
  probe.batch=real.batch.bind(real);
  probe.prepare=(sql:string)=>{
    const prepared=real.prepare(sql);if(!pendingQuery(sql))return prepared;
    return new Proxy(prepared,{get(t,k){
      if(k==='bind')return (...args:unknown[])=>{
        const bound=t.bind(...args);
        return new Proxy(bound,{get(s,method){
          if(method==='first')return async()=>{
            const r=await s.first();
            if(++checks===1){
              expect(r).toBeNull();expect(await row()).toBeNull();
              await auditStatement(real,{actor:'user:u_admin',userId:null,requestId:null,at,entity,entityId:id,action:'update',after:{reason_note:'Fake late value',amount:7}}).run();
              inserted=true;
            }
            return r;
          };
          const v=Reflect.get(s,method,s);return typeof v==='function'?v.bind(s):v;
        }});
      };
      const v=Reflect.get(t,k,t);return typeof v==='function'?v.bind(t):v;
    }});
  };
  // Mutation deleting the final check resolves instead of rejecting: this assertion kills it.
  await expect(redactAudit(probe,request(id))).rejects.toThrow('audit redaction scope changed; retry');
  expect(checks).toBe(2);expect(inserted).toBe(true);
  const before=await row();expect(before).toMatchObject({redaction_id:null,redacted_at:null});
  expect(JSON.parse(before!.after_json)).toEqual({reason_note:'Fake late value',amount:7});
  expect((await redactAudit(real,request(id))).rows).toBe(1);
  const done=await row();expect(done).toMatchObject({id:before!.id,redaction_id:expect.any(String),redacted_at:expect.any(String)});
  expect(JSON.parse(done!.after_json)).toEqual({reason_note:'[REDACTED]',amount:7});
  expect((await redactAudit(real,request(id))).rows).toBe(0);expect(await row()).toEqual(done);
},timeout);

// Read the real helper's SQL, not a handwritten replica of the condition.
async function completionSql(){
  const real=env.DB,probe=Object.create(real) as D1Database;let captured='';
  probe.prepare=(sql:string)=>{if(pendingQuery(sql))captured=sql;return real.prepare(sql);};
  probe.batch=real.batch.bind(real);
  expect((await redactAudit(probe,request(ulid()))).rows).toBe(0);
  if(!captured)throw Error('completion SELECT not captured');
  // The only adaptation is dropping the physical index hint for synthetic CTE rows.
  // Everything in the WHERE condition, receipt check, and bind order stays intact.
  return captured.replace(/\s+INDEXED BY idx_audit_entity\b/i,'');
}
const metadata="WITH audit_log(id,entity,entity_id,action,redaction_id,redacted_at) AS (VALUES ('row','payment_requests','target','update','permit',?5),('receipt','audit_log','permit','redact',NULL,NULL)), audit_redactions(id,status,rows_redacted,fields_json) AS (VALUES ('permit',?3,?4,?2)) ";
type Meta=[string,number,string|null];
const incomplete=async(sql:string,m:Meta)=>!!await stmt(metadata+sql,JSON.stringify([[entity,'target']]),JSON.stringify(['reason_note']),...m).first();
function removeOnce(sql:string,part:string){
  if(sql.split(part).length!==2)throw Error('expected exactly one mutation anchor: '+part);
  return sql.replace(part,'');
}
const cases:{id:string;part:string;invalid:Meta}[]=[
  {id:'A02 open permit',part:" AND p.status='closed'",invalid:['open',1,at]},
  {id:'A03 zero processed count',part:' AND p.rows_redacted>0',invalid:['closed',0,at]},
  {id:'A04 missing redaction timestamp',part:'a.redacted_at IS NOT NULL AND ',invalid:['closed',1,null]}
];
for(const c of cases)it(c.id+' is incomplete even with all other metadata evidence present',async()=>{
  const sql=await completionSql();
  expect(await incomplete(sql,['closed',1,at]),'valid metadata control').toBe(false);
  expect(await incomplete(sql,c.invalid),'installed completion predicate must reject').toBe(true);
  // Manual single-condition mutation on the isolated SELECT: show that it changes
  // the oracle; execute the original again to verify restoration. No schema edits.
  expect(await incomplete(removeOnce(sql,c.part),c.invalid),'isolated mutant must violate the oracle').toBe(false);
  expect(await incomplete(sql,c.invalid),'restored original').toBe(true);
},timeout);

// Follow-up to engineer's verified 5fac308: real D1 integration probes for the two surviving mutants.
// Fictional isolated data only. No existing tests, production triggers or service code changed.
// Money logic reviewed by ChatGPT only, not an independent human review.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,stmt,ulid,jan,active,invoice,ctx,admin,owner,receipt,issues,snapshot } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { record } from '../src/modules/billing/service';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { applyCredit,readInvoiceCredit } from '../src/modules/billing/credit-applications';
import { redactAudit } from '../src/worker/audit-redaction';
import { auditStatement } from '../src/worker/tx';
const at=jan.toISOString(),timeout=120000;
beforeAll(async()=>{await resetFamilies();},timeout);
const clock=()=>ctx(admin,env.DB,jan);
const hash=()=>crypto.randomUUID().replace(/-/g,'').repeat(2);

// C09: real credit application of 400 leaves debt 600. A fresh payment with 601
// available passes the payment limit. Its partial snapshot passes the independent
// status CASE because 601 != 600. Only 0038:276 can reject the oversized INSERT.
// Calling record for the negative case would let its service precheck mask this mutant.
it('C09 0038:276 rejects a raw cash allocation of 601 after a real 400 credit application',async()=>{
  await active('invoice','payment','payment_reversal','credit_application');
  const f=(await createCard('+12025550195')).family.id,origin=(await invoice(f)).id,target=(await invoice(f,'USD',true,'2026-02-01','2026-03-01')).id;
  const p=await record(clock(),{...receipt(f,origin,1000),paid_at:at});
  const r=await reversePayment(ctx(owner,env.DB,jan),{payment_id:p.payment_id,currency:'USD',mode:'to_credit',reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:crypto.randomUUID()});
  expect(r.credit_lot_id).toEqual(expect.any(String));
  const applied=await applyCredit(clock(),{origin_id:r.credit_lot_id,invoice_id:target,amount:400,currency:'USD',idempotency_key:crypto.randomUUID()});
  expect(await stmt('SELECT origin_id,invoice_id,amount,currency FROM credit_applications WHERE id=?1',applied.credit_application_id).first()).toEqual({origin_id:r.credit_lot_id,invoice_id:target,amount:400,currency:'USD'});
  expect(await readInvoiceCredit(clock(),target)).toMatchObject({settled:400,outstanding:600});
  expect(await stmt('SELECT status,total,deleted_at FROM invoices WHERE id=?1',target).first()).toEqual({status:'partial',total:1000,deleted_at:null});
  expect(await issues()).toEqual([]);
  const bad=ulid(),allocation=ulid(),before=await snapshot();
  const credits=()=>Promise.all([stmt('SELECT * FROM credit_applications WHERE id=?1',applied.credit_application_id).first(),stmt('SELECT * FROM credit_balance_lots WHERE id=?1',r.credit_lot_id).first()]);
  const beforeCredit=await credits();
  // The negative batch contains no service validation or other business assertion.
  await expect(env.DB.batch([
    stmt("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at,created_by) VALUES(?1,?2,'payment',601,'USD',?3,?4,?5,?3,?3,'user:u_admin')",bad,f,at,hash(),hash()),
    stmt("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,'USD',601,'partial',?4,?4,'user:u_admin')",allocation,bad,target,at)
  ])).rejects.toThrow(/billing_allocation_conflict/);
  expect(await snapshot()).toEqual(before);expect(await credits()).toEqual(beforeCredit);
  expect(await stmt('SELECT id FROM payments WHERE id=?1',bad).first()).toBeNull();
  expect(await stmt('SELECT id FROM payment_allocations WHERE id=?1',allocation).first()).toBeNull();
  // Positive exact-remainder control uses the ordinary posting path, including ledger/audit.
  const good=await record(clock(),{...receipt(f,target,600),paid_at:at});
  expect(await stmt('SELECT amount,invoice_status_after FROM payment_allocations WHERE payment_id=?1 AND invoice_id=?2',good.payment_id,target).first()).toEqual({amount:600,invoice_status_after:'paid'});
  expect(await readInvoiceCredit(clock(),target)).toMatchObject({settled:1000,outstanding:0});
  expect(await stmt('SELECT status FROM invoices WHERE id=?1',target).first()).toEqual({status:'paid'});
  expect(await credits()).toEqual(beforeCredit);expect(await issues()).toEqual([]);
},timeout);

// A05: unlike A01's empty scope, begin with a real committed audit row and a
// non-null high-water key. After the last snapshot scan, the first pending check
// sees no remaining rows. Insert an earlier (at,id) before the final check.
it('A05 final hasPending retry fence rejects a late row behind a committed cursor',async()=>{
  const entity='payment_requests',target=ulid(),real=env.DB,proxy=Object.create(real) as D1Database,lateAt='2026-01-14T12:00:00.000Z';
  const req={targets:[{entity,entityId:target}],fields:['reason_note'],reason:'erasure_request',actor:'user:u_admin' as const,userId:'u_admin',now:jan};
  type Row={id:string;at:string;after_json:string;redaction_id:string|null;redacted_at:string|null};
  const auditRows=async()=>(await stmt('SELECT id,at,after_json,redaction_id,redacted_at FROM audit_log WHERE entity=?1 AND entity_id=?2 ORDER BY at,id',entity,target).all<Row>()).results;
  const seed=(stamp:string,n:number)=>auditStatement(real,{actor:'user:u_admin',userId:'u_admin',requestId:null,at:stamp,entity,entityId:target,action:'update',after:{reason_note:'Fake probe '+n,amount:n}}).run();
  await seed(at,7);const original=(await auditRows())[0]!;
  let checks=0,committed:Row|undefined;
  proxy.batch=real.batch.bind(real);
  proxy.prepare=(sql:string)=>{
    const p=real.prepare(sql);
    if(!/^\s*SELECT\s+1\s+FROM\s+audit_log\b/i.test(sql)||!/\bLIMIT\s+1\b/i.test(sql))return p;
    return new Proxy(p,{get(t,k){
      if(k==='bind')return (...args:unknown[])=>{const b=t.bind(...args);return new Proxy(b,{get(s,m){
        if(m==='first')return async()=>{const result=await s.first();
          if(++checks===1){
            expect(result).toBeNull();
            const rows=await auditRows();expect(rows).toHaveLength(1);committed=rows[0]!;
            expect(committed).toMatchObject({id:original.id,at,redaction_id:expect.any(String),redacted_at:expect.any(String)});
            expect(JSON.parse(committed.after_json)).toEqual({reason_note:'[REDACTED]',amount:7});
            await seed(lateAt,8);
          }
          return result;
        };
        const v=Reflect.get(s,m,s);return typeof v==='function'?v.bind(s):v;
      }});};
      const v=Reflect.get(t,k,t);return typeof v==='function'?v.bind(t):v;
    }});
  };
  // Removing audit-redaction.ts:160 resolves instead of rejecting and kills this test.
  await expect(redactAudit(proxy,req)).rejects.toThrow('audit redaction scope changed; retry');
  expect(checks).toBe(2);expect(committed).toBeDefined();
  const partial=await auditRows();expect(partial).toHaveLength(2);
  expect(partial[0]).toMatchObject({at:lateAt,redaction_id:null,redacted_at:null});
  expect(JSON.parse(partial[0]!.after_json)).toEqual({reason_note:'Fake probe 8',amount:8});
  expect(partial[1]).toEqual(committed);
  expect((await redactAudit(real,req)).rows).toBe(1);
  const done=await auditRows();expect(done[0]).toMatchObject({id:partial[0]!.id,at:lateAt,redaction_id:expect.any(String),redacted_at:expect.any(String)});
  expect(JSON.parse(done[0]!.after_json)).toEqual({reason_note:'[REDACTED]',amount:8});expect(done[1]).toEqual(committed);
  expect((await redactAudit(real,req)).rows).toBe(0);expect(await auditRows()).toEqual(done);
},timeout);

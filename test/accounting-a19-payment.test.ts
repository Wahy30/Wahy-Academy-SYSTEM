// A19 shared payment staging: explicit atomic receipt, request confirmation and replay. Fictional data.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import type { Currency } from '../src/contracts/types';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createRequest,decide } from '../src/modules/billing/requests';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-03-10T12:00:00.000Z',now=new Date(at),late='2026-01-31T21:30:00.000Z';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
function ctx(p:Principal=admin,db=env.DB):Ctx{return {db,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const snapshot=()=>Promise.all(['invoices','payments','payment_allocations','payment_requests','payment_request_allocations','payment_posting_deferrals','journal_entries','journal_lines','audit_log','events'].map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
async function fixture(f:string,currency:Currency,paid_at=late){
 const i=ulid();await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-01',?3,1000,0,1000,'open',?4,?4,'user:u_admin')",i,f,currency,at);
 return {family_id:f,amount:100,currency,paid_at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i,amount:100}]};
}
const lock=(period:string)=>run('INSERT INTO period_locks(id,period,created_at,created_by) VALUES(?1,?2,?3,?4)',ulid(),period,at,'user:u_owner');
async function verify(id:string,day:string,original:string|null,cur:Currency){
 expect(await stmt('SELECT paid_at,created_at,currency FROM payments WHERE id=?1',id).first()).toEqual({paid_at:original===null?at:late,created_at:at,currency:cur});
 const j=await stmt("SELECT id,posting_date,currency,status FROM journal_entries WHERE source_type='payment' AND source_id=?1",id).first<{id:string;posting_date:string;currency:Currency;status:string}>();
 expect(j).toMatchObject({posting_date:day,currency:cur,status:'posted'});
 const d=await stmt('SELECT original_date,posting_date,reason_code,journal_id FROM payment_posting_deferrals WHERE payment_id=?1',id).first();
 if(original===null)expect(d).toBeNull();else expect(d).toEqual({original_date:original,posting_date:day,reason_code:'closed_period_late_receipt',journal_id:j!.id});
 expect(await sourceIssues(env.DB,'payment',id)).toEqual([]);
}
it('A19 atomically records active receipts and confirmations, preserves disabled source and exact retries',async()=>{
 await resetFamilies();const f=(await createCard('+12025550193')).family.id;
 await lock('2026-01');const disabled=await record(ctx(),await fixture(f,'USD'));expect(await sourceIssues(env.DB,'payment',disabled.payment_id)).toEqual(['missing']);
 const s=await stmt("SELECT updated_at FROM financial_source_types WHERE code='payment'").first<{updated_at:string}>();await setFinancialSourceActive(ctx(owner),{source_type:'payment',active:true,expected_updated_at:s!.updated_at});
 const v=await fixture(f,'USD'),p=await record(ctx(),v);await verify(p.payment_id,'2026-02-01','2026-01-31','USD');const replay=await snapshot();expect(await record(ctx(),v)).toEqual(p);expect(await snapshot()).toEqual(replay);
 const ordinary=await record(ctx(),await fixture(f,'EGP',at));await verify(ordinary.payment_id,'2026-03-10',null,'EGP');
 const request=await createRequest(ctx(),await fixture(f,'EGP')),confirmed=await decide(ctx(owner),request.request_id,{decision:'confirm'});expect(confirmed.status).toBe('confirmed');await verify(confirmed.confirmed_payment_id!,'2026-02-01','2026-01-31','EGP');
 const stable=await snapshot();await expect(decide(ctx(owner),request.request_id,{decision:'confirm'})).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(stable);
 // A competing close of the target month rolls back every staged write; fresh retry selects March.
 const raced=await fixture(f,'USD'),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let settled:Awaited<ReturnType<typeof snapshot>>|undefined;
 proxy.batch=async stmts=>{await lock('2026-02');settled=await snapshot();return real.batch(stmts);};
 await expect(record(ctx(admin,proxy),raced)).rejects.toMatchObject({code:'conflict'});expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
 const next=await record(ctx(),raced);await verify(next.payment_id,'2026-03-01','2026-01-31','USD');
 const blocked=await createRequest(ctx(),await fixture(f,'EGP'));await lock('2026-03');const before=await snapshot();
 await expect(decide(ctx(owner),blocked.request_id,{decision:'confirm'})).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(before);
},120000);

// AUD-004 — ported from evidence branch 3642ef9; fictional data and isolated storage.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-11-15T12:00:00.000Z',now=new Date(at),timeout=120000;
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{
  return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};
}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
async function capture(f:()=>Promise<unknown>){try{await f();return null;}catch(e){return e;}}
async function allocationSnapshot(payment:string){
  const row=await stmt('SELECT id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,deleted_at FROM payment_allocations WHERE payment_id=?1',payment).first<{id:string;payment_id:string;invoice_id:string;currency:string;amount:number;invoice_status_after:string;created_at:string;updated_at:string;deleted_at:string|null}>();
  if(!row)throw Error('missing allocation fixture '+payment);return row;
}
function assertAllocationRefusal(err:unknown,label:string){
  if(err!==null)expect.soft(String(err),label+' rejection must be a financial guard, not a SQL/fixture error').toMatch(/billing_.*(?:immutable|conflict|append_only)|ledger_immutable/i);
  expect.soft(err!==null,label+' UPDATE must be refused').toBe(true);
}

async function enable(...types:string[]){
  for(const source_type of types){const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');if(s.active===0)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});}
}
let phone=175;
async function family(){phone++;if(phone>199)throw Error('fictional phone range exhausted');return (await createCard('+1202555'+String(phone).padStart(4,'0'))).family.id;}
async function fixture(){
  const f=await family(),t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake QA Teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake QA Child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,at);
  return {f,sub};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
function body(f:Fixture,n=1000,start='2026-01-01',end='2026-02-01',discount=0){return {family_id:f.f,period_start:start,period_end:end,due_date:start,currency:'USD',discount:{mode:'amount',value:discount},lines:[{subscription_id:f.sub,currency:'USD',amount:n,discount:{mode:'amount',value:0}}]};}
async function invoice(f:Fixture,n=1000,start='2026-01-01',end='2026-02-01'){
  const d=await createInvoiceDraft(ctx(),body(f,n,start,end)),i=await confirmInvoiceDraft(ctx(),{draft_id:d.draft_id});
  const j=await stmt("SELECT id FROM journal_entries WHERE source_type='invoice' AND source_id=?1 AND posting_kind='issue' AND status='posted'",i.invoice_id).first<{id:string}>();
  if(!j)throw Error('fixture invoice journal missing');return {id:i.invoice_id,journal:j.id};
}
function paymentInput(f:string,i:string,amount:number,paid_at=at){return {family_id:f,amount,currency:'USD',paid_at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i,amount}]};}
async function paid(f:string,i:string,n:number,instant=at){const input=paymentInput(f,i,n,instant),p=await record(ctx(),input);return {...p,input};}
const backfill=(p:string)=>backfillLedgerSource(ctx(),{source_type:'payment',source_id:p});
it('AUD-004 preserves exact receipt replay even after a prohibited snapshot edit attempt',async()=>{
    await resetFamilies();await enable('invoice','payment');const f=await fixture(),i=await invoice(f),p=await paid(f.f,i.id,100);await backfill(p.payment_id);
    const expected={payment_id:p.payment_id,reference:p.reference,amount:p.amount,currency:p.currency,allocations:p.allocations},before=await allocationSnapshot(p.payment_id);
    expect(before,'AUD-004 initial snapshot').toMatchObject({invoice_id:i.id,amount:100,invoice_status_after:'partial'});
    expect(await record(ctx(),p.input),'AUD-004 unmodified replay control').toEqual(expected);
    const err=await capture(()=>run("UPDATE payment_allocations SET invoice_status_after='paid' WHERE id=?1",before.id));
    assertAllocationRefusal(err,'AUD-004 status snapshot');
    expect.soft(await allocationSnapshot(p.payment_id),'AUD-004 persisted allocation snapshot').toEqual(before);
    expect(await record(ctx(),p.input),'AUD-004 exact replay after attempted edit').toEqual(expected);
    // A later payment legitimately changes the current invoice to paid, not the old receipt snapshot.
    const final=await paid(f.f,i.id,900);await backfill(final.payment_id);
    expect(await stmt('SELECT status FROM invoices WHERE id=?1',i.id).first()).toEqual({status:'paid'});
    expect(await allocationSnapshot(p.payment_id)).toEqual(before);
    expect(await record(ctx(),p.input)).toEqual(expected);
    const settled=await allocationSnapshot(final.payment_id);
    expect(settled).toMatchObject({invoice_id:i.id,amount:900,invoice_status_after:'paid'});
    const downgrade=await capture(()=>run("UPDATE payment_allocations SET invoice_status_after='partial' WHERE id=?1",settled.id));
    assertAllocationRefusal(downgrade,'AUD-004 paid snapshot downgrade');
    expect(await allocationSnapshot(final.payment_id)).toEqual(settled);
    expect(await record(ctx(),final.input)).toEqual({payment_id:final.payment_id,reference:expect.stringMatching(/^PAY\/\d{4}\/\d{5}$/),amount:final.amount,currency:final.currency,allocations:final.allocations});
  },timeout);

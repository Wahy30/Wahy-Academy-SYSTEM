// AUD-003 — ported from evidence branch 3642ef9; fictional data and isolated storage.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Equal receipts in this older scenario are intentional; acknowledge only the specified writes.
import { seedUsdEgpRate } from './support/fx';
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { createCreditNote,confirmCreditNote } from '../src/modules/billing/credit-notes';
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
async function count(sql:string,...args:unknown[]){const r=await stmt(sql,...args).first<{n:number}>();if(!r||!Number.isSafeInteger(r.n))throw Error('invalid fixture count');return r.n;}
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
let phone=170;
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
async function paid(f:string,i:string,n:number,instant=at,duplicate_ack=false){const input={...paymentInput(f,i,n,instant),...(duplicate_ack?{duplicate_ack:true}:{})},p=await record(ctx(),input);return {...p,input};}
const backfill=(p:string)=>backfillLedgerSource(ctx(),{source_type:'payment',source_id:p});
async function note(i:string,n:number){const d=await createCreditNote(ctx(),{invoice_id:i,amount:n,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});await confirmCreditNote(ctx(owner),d.credit_note_id);return d.credit_note_id;}
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it('AUD-003 refuses moving a recorded allocation to ordinary or credited invoices',async()=>{
    await resetFamilies();await seedUsdEgpRate(env.DB);await enable('invoice','payment','credit_note');const f=await fixture(),a=await invoice(f),b=await invoice(f,1000,'2026-02-01','2026-03-01'),c=await invoice(f,1000,'2026-03-01','2026-04-01');
    await note(c.id,100);
    // Prepare both independently before either update, so one failed invariant cannot poison the next setup.
    const p1=await paid(f.f,a.id,100),p2=await paid(f.f,a.id,100,at,true);await backfill(p1.payment_id);await backfill(p2.payment_id);
    expect(await stmt('SELECT status FROM invoices WHERE id=?1',b.id).first()).toEqual({status:'open'});
    expect(await count("SELECT COUNT(*) AS n FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=?1 AND h.status='confirmed'",c.id),'AUD-003 credited target setup').toBe(1);
    for(const {target,p,kind} of [{target:b.id,p:p1,kind:'ordinary target'},{target:c.id,p:p2,kind:'confirmed-credit-note target'}]){
      const label='AUD-003 '+kind,before=await allocationSnapshot(p.payment_id);
      expect(before,label+' original allocation').toMatchObject({invoice_id:a.id,amount:100,invoice_status_after:'partial'});
      const err=await capture(()=>run('UPDATE payment_allocations SET invoice_id=?2 WHERE id=?1',before.id,target));
      assertAllocationRefusal(err,label);
      expect.soft(await allocationSnapshot(p.payment_id),label+' immutable allocation snapshot').toEqual(before);
      expect(await record(ctx(),p.input)).toEqual({payment_id:p.payment_id,reference:expect.stringMatching(/^PAY\/\d{4}\/\d{5}$/),amount:p.amount,currency:p.currency,allocations:p.allocations});
    }
    // Positive control: ordinary new allocations still work, without rewriting either original.
    const before=await allocationSnapshot(p1.payment_id),next=await paid(f.f,a.id,800);
    await backfill(next.payment_id);
    expect(await stmt('SELECT status FROM invoices WHERE id=?1',a.id).first()).toEqual({status:'paid'});
    expect(await allocationSnapshot(p1.payment_id)).toEqual(before);
    expect(await record(ctx(),p1.input)).toEqual({payment_id:p1.payment_id,reference:expect.stringMatching(/^PAY\/\d{4}\/\d{5}$/),amount:p1.amount,currency:p1.currency,allocations:p1.allocations});
  },timeout);

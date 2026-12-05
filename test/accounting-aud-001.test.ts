// AUD-001 — ported paid-invoice probe, with raw DB and positive lifecycle controls.
// Fictional data only. This file has one test and isolated Workers Vitest storage.
import { seedUsdEgpRate } from './support/fx';
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft,voidConfirmedInvoice } from '../src/modules/billing/invoice-lifecycle';
import { reverseJournal } from '../src/modules/billing/ledger-posting';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { createCreditNote,confirmCreditNote } from '../src/modules/billing/credit-notes';
import { applyCredit } from '../src/modules/billing/credit-applications';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-11-15T12:00:00.000Z',now=new Date(at),day='2026-11-15';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{
  return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};
}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
async function count(sql:string,...args:unknown[]){const r=await stmt(sql,...args).first<{n:number}>();if(!r||!Number.isSafeInteger(r.n))throw Error('invalid fixture count');return r.n;}
async function enable(...types:string[]){
  for(const source_type of types){const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');if(s.active===0)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});}
}
let phone=160;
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
  if(!j)throw Error('fixture invoice journal missing');return {id:i.invoice_id,journal:j.id,draft:d.draft_id};
}
function paymentInput(f:string,i:string,amount:number,paid_at=at){return {family_id:f,amount,currency:'USD',paid_at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i,amount}]};}
async function paid(f:string,i:string,n:number,instant=at){const input=paymentInput(f,i,n,instant),p=await record(ctx(),input);return {...p,input};}
const backfill=(p:string)=>backfillLedgerSource(ctx(),{source_type:'payment',source_id:p});
type Invoice=Awaited<ReturnType<typeof invoice>>;
async function snapshot(){return Promise.all(['invoices','invoice_draft_history','payments','payment_allocations','credit_notes','credit_note_history','credit_ledger','credit_applications','payment_reversals','payment_reversal_receipts','journal_entries','journal_lines','audit_log','events'].map(async t=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results));}
const reversalHeader=(id:string,original:string)=>stmt("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,created_at,created_by,updated_at) VALUES(?1,'journal_reversal',?2,'reverse',?3,'USD',?2,'draft',?4,'user:u_admin',?4)",id,original,day,at);
const reverseCount=(original:string)=>count('SELECT COUNT(*) AS n FROM journal_entries WHERE reversal_of=?1',original);
async function blocked(i:Invoice,expectedStatus:'partial'|'paid'){
  expect(await stmt('SELECT status FROM invoices WHERE id=?1',i.id).first()).toEqual({status:expectedStatus});
  const before=await snapshot();
  await expect(reverseJournal(ctx(),{journal_id:i.journal,posting_date:day})).rejects.toMatchObject({code:'conflict'});
  await expect(reversalHeader(ulid(),i.journal).run()).rejects.toThrow(/ledger_post_conflict/);
  expect(await reverseCount(i.journal)).toBe(0);expect(await snapshot()).toEqual(before);
}
async function note(i:Invoice,n:number){
  const d=await createCreditNote(ctx(),{invoice_id:i.id,amount:n,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});
  await confirmCreditNote(ctx(owner),d.credit_note_id);return d.credit_note_id;
}
async function checkVoid(i:Invoice){
  expect(await voidConfirmedInvoice(ctx(),{draft_id:i.draft,reason_code:'correction'})).toEqual({invoice_id:i.id,draft_id:null});
  expect(await stmt('SELECT status FROM invoices WHERE id=?1',i.id).first()).toEqual({status:'void'});
  const reversal=await stmt("SELECT id FROM journal_entries WHERE reversal_of=?1 AND status='posted'",i.journal).first<{id:string}>();if(!reversal)throw Error('missing sanctioned reversal');
  expect(await reverseCount(i.journal)).toBe(1);
  expect(await sourceIssues(env.DB,'invoice',i.id)).toEqual([]);
  // The invoice is now void, but replay of the already posted exact reversal must stay read-only.
  const before=await snapshot();expect(await reverseJournal(ctx(),{journal_id:i.journal,posting_date:day})).toEqual({journal_id:reversal.id});
  expect(await snapshot()).toEqual(before);
}
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it('AUD-001 refuses generic reversal of a paid invoice journal, including late finalize, while preserving sanctioned void and replay',async()=>{
  await resetFamilies();await seedUsdEgpRate(env.DB);await enable('invoice','payment','journal_reversal','credit_note','credit_application','payment_reversal');
  const f=await fixture(),i=await invoice(f),p=await paid(f.f,i.id,1000);await backfill(p.payment_id);
  expect(await sourceIssues(env.DB,'invoice',i.id)).toEqual([]);await blocked(i,'paid');
  const partial=await invoice(f,1000,'2026-02-01','2026-03-01'),pp=await paid(f.f,partial.id,1);await backfill(pp.payment_id);await blocked(partial,'partial');
  const credited=await invoice(f,1000,'2026-03-01','2026-04-01');await note(credited,100);await blocked(credited,'partial');
  const originNote=await note(i,100),lot=await stmt("SELECT id FROM credit_ledger WHERE source_type='credit_note' AND source_id=?1 AND origin_id IS NULL",originNote).first<{id:string}>();
  if(!lot)throw Error('missing credit fixture');
  const applied=await invoice(f,1000,'2026-04-01','2026-05-01');
  await applyCredit(ctx(),{origin_id:lot.id,invoice_id:applied.id,amount:100,currency:'USD',idempotency_key:crypto.randomUUID()});
  await blocked(applied,'partial');
  // Ordinary unpaid correction remains legal, and so does correction after every allocation has
  // a sealed full payment reversal. No new exception for merely soft-deleted allocations.
  const unpaid=await invoice(f,1000,'2026-05-01','2026-06-01');await checkVoid(unpaid);
  const sealed=await invoice(f,1000,'2026-06-01','2026-07-01'),sp=await paid(f.f,sealed.id,1000);await backfill(sp.payment_id);
  await reversePayment(ctx(owner),{payment_id:sp.payment_id,currency:'USD',mode:'cash_correction',reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:crypto.randomUUID()});
  expect(await stmt('SELECT status FROM invoices WHERE id=?1',sealed.id).first()).toEqual({status:'open'});
  await checkVoid(sealed);
  // A valid raw reversal draft existed while the invoice was unpaid. Payment subsequently wins;
  // the new finalization guard must refuse the now-ineligible draft even with exact inverse lines.
  const late=await invoice(f,1000,'2026-07-01','2026-08-01'),rev=ulid();
  const originals=(await stmt('SELECT id,account_id,category_version_id,currency,debit,credit FROM journal_lines WHERE entry_id=?1 ORDER BY id',late.journal).all<{id:string;account_id:string;category_version_id:string|null;currency:string;debit:number;credit:number}>()).results;
  expect(originals).toHaveLength(2);
  await env.DB.batch([reversalHeader(rev,late.journal),...originals.map(l=>stmt("INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,reverses_line_id,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,'user:u_admin')",ulid(),rev,l.currency,l.account_id,l.category_version_id,l.credit,l.debit,l.id,at))]);
  const lp=await paid(f.f,late.id,1000);await backfill(lp.payment_id);
  expect(await stmt('SELECT status FROM invoices WHERE id=?1',late.id).first()).toEqual({status:'paid'});
  const before=await snapshot();await expect(run("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1",rev,at)).rejects.toThrow(/ledger_post_conflict/);
  expect(await stmt('SELECT status,posted_at FROM journal_entries WHERE id=?1',rev).first()).toEqual({status:'draft',posted_at:null});
  expect(await snapshot()).toEqual(before);
},120000);

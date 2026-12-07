// AUD-005 — ported from evidence branch 3642ef9, with DB/concurrency/history controls.
// One isolated Workers Vitest file/test, fictional data only; no external calls.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { postJournal } from '../src/modules/billing/ledger-posting';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { registerFinancialSource,setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
import { historicalDuplicateFixture } from './support/accounting-historical-journal-fixture';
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
let phone=150;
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
const line=(account_id:string,category_version_id:string|null,debit:number,credit:number)=>({account_id,category_version_id,currency:'USD',debit,credit,reverses_line_id:null});
function paymentPosting(id:string,posting_date:string,posting_kind='record',n=1){return {source_type:'payment',source_id:id,posting_kind,posting_date,currency:'USD',reversal_of:null,lines:[line('la_cash',null,n,0),line('la_receivable',null,0,n)]};}
async function snapshot(){return Promise.all(['journal_entries','journal_lines','audit_log','events'].map(async t=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results));}
const rawHeader=(source_id:string,kind:string,verb='INSERT')=>run(verb+" INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,'payment',?2,?3,?4,'USD','draft',?5,'user:u_admin',?5)",ulid(),source_id,kind,day,at);
it('AUD-005 allows exact replay but refuses a second journal for a payment with another posting kind',async()=>{
  await resetFamilies();await enable('invoice','payment');const f=await fixture(),i=await invoice(f),p=await paid(f.f,i.id,1),j=await backfill(p.payment_id);
  const exact=paymentPosting(p.payment_id,day),alternate=paymentPosting(p.payment_id,day,'record_again'),before=await snapshot();
  expect((await postJournal(ctx(),exact)).journal_id).toBe(j.journal_id);
  await expect(postJournal(ctx(),alternate)).rejects.toMatchObject({code:'conflict'});
  for(const verb of ['INSERT','INSERT OR IGNORE','INSERT OR REPLACE'])await expect(rawHeader(p.payment_id,'raw_extra',verb)).rejects.toThrow(/ledger_duplicate/);
  expect(await count("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='payment' AND source_id=?1",p.payment_id)).toBe(1);
  expect(await snapshot()).toEqual(before);
  // A persisted draft also reserves the known source; different kind cannot evade it.
  const draftSource=ulid();await rawHeader(draftSource,'record');
  await expect(rawHeader(draftSource,'other')).rejects.toThrow(/ledger_duplicate/);
  // Concurrent alternate-kind submissions: precisely one winner, exact replay of winner still works.
  // Historical missing-payment fixture: both standalone posting attempts must start without a journal.
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  await run("UPDATE financial_source_types SET active=0 WHERE code='payment'");const concurrent=await paid(f.f,i.id,1,at,true);await enable('payment');
  const a=paymentPosting(concurrent.payment_id,day),b=paymentPosting(concurrent.payment_id,day,'race_extra');
  const results=await Promise.allSettled([postJournal(ctx(),a),postJournal(ctx(),b)]);
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  const loser=results.find(r=>r.status==='rejected');expect(loser).toMatchObject({status:'rejected',reason:{code:'conflict'}});
  const winningIndex=results.findIndex(r=>r.status==='fulfilled'),winner=results[winningIndex];
  if(!winner||winner.status!=='fulfilled')throw Error('missing race winner');
  expect(await postJournal(ctx(),winningIndex===0?a:b)).toEqual(winner.value);
  expect(await count("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='payment' AND source_id=?1",concurrent.payment_id)).toBe(1);
  // Custom types retain the original tuple semantics; no new policy is silently applied.
  await registerFinancialSource(ctx(owner),{code:'audit_custom'});await enable('audit_custom');
  const custom={...paymentPosting(ulid(),day),source_type:'audit_custom'};
  const c1=await postJournal(ctx(),custom),c2=await postJournal(ctx(),{...custom,posting_kind:'second'});
  expect(c1.journal_id).not.toBe(c2.journal_id);
  // Historical corruption can still be inspected and is never repaired by migration 0045.
  // Test-only single batch with guard restored; exact existing generic replay remains read-only.
  const historical=await historicalDuplicateFixture(env.DB,db=>postJournal(ctx(admin,db),alternate));
  expect(historical.journal_id).not.toBe(j.journal_id);
  // عقد ٧ ديسمبر ٢٠٢٦ (0192): القيد التاني بنوع ترحيل مختلف ← posting_kind_mismatch بدل amount_mismatch العام.
  expect(await sourceIssues(env.DB,'payment',p.payment_id)).toEqual(expect.arrayContaining(['duplicate','posting_kind_mismatch']));
  const corrupted=await snapshot();expect(await postJournal(ctx(),exact)).toEqual({journal_id:j.journal_id});expect(await postJournal(ctx(),alternate)).toEqual(historical);
  await expect(postJournal(ctx(),paymentPosting(p.payment_id,day,'third'))).rejects.toMatchObject({code:'conflict'});
  await expect(backfill(p.payment_id)).rejects.toMatchObject({code:'conflict'});
  expect(await snapshot()).toEqual(corrupted);
},120000);

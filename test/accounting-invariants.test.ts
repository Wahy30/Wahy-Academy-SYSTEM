// Accounting invariant probes, fictional staging data only. Intentionally expect SAFE behavior, not today's bugs.
// Run only on pilot/accounting-audit. Static review by ChatGPT only; failures require local diagnosis.
// Workers Vitest isolates storage per file, not per test. Never weaken guards during assertions or fixture inserts.
import { env } from 'cloudflare:test';
import { afterEach,beforeAll,beforeEach,describe,expect,it } from 'vitest';
import { ApiError,type Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft,readConfirmedInvoicePayments } from '../src/modules/billing/invoice-lifecycle';
import { issueInvoice } from '../src/modules/billing/invoice-issuance';
import { createCreditNote,confirmCreditNote,readCreditNote,readFamilyCredit } from '../src/modules/billing/credit-notes';
import { readCreditOrigin,readInvoiceCredit } from '../src/modules/billing/credit-applications';
import { postJournal,reverseJournal } from '../src/modules/billing/ledger-posting';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { createExpense,readExpenseDraft } from '../src/modules/billing/expenses';
import { confirmExpense,readExpense,voidExpense } from '../src/modules/billing/expense-ledger';
import { readLedgerJournal } from '../src/modules/billing/ledger-reports';
import { onFamilyAnonymized } from '../src/modules/billing/handlers';
import { cairoToday,offsetMinutes } from '../src/shared/time';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';

const at='2026-11-15T12:00:00.000Z',now=new Date(at),day='2026-11-15',timeout=120000;
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{
  return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};
}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const hash=()=>crypto.randomUUID().replace(/-/g,'').repeat(2);
async function count(sql:string,...args:unknown[]){const r=await stmt(sql,...args).first<{n:number}>();if(!r||!Number.isSafeInteger(r.n))throw Error('invalid fixture count');return r.n;}
async function capture(f:()=>Promise<unknown>){try{await f();return null;}catch(e){return e;}}
function safeRefusal(e:unknown){if(e!==null&&!(e instanceof ApiError))throw e;return e instanceof ApiError&&['conflict','validation'].includes(e.code);}
const sizeRefusal=(e:unknown)=>e instanceof ApiError&&e.code==='conflict'&&/limit|bound|narrow|size|too many|export|page|review|selection|500/i.test(e.message);
async function assertSize(name:string,match:(sql:string)=>boolean,f:(db:D1Database)=>Promise<unknown>){
  const observed=observeReads(match),e=await capture(()=>f(observed.db));
  if(e!==null&&!(e instanceof ApiError))throw e;
  expect.soft(sizeRefusal(e),name+': '+(e===null?'501 rows returned without a size conflict':String(e))).toBe(true);
  assertBoundedReads(name,observed.reads);
}
function assertBoundedReads(name:string,reads:readonly {sql:string;size:number}[]){
  // An implementation may short-circuit using COUNT/EXISTS instead of reading rows.
  // If it materializes the detail list, a LIMIT 501 sentinel is allowed; unbounded all() is not.
  for(const r of reads)expect.soft(r.size<=501&&/\bLIMIT\b/i.test(r.sql),name+': materialized '+r.size+' rows; '+r.sql).toBe(true);
}
async function allocationSnapshot(payment:string){
  const row=await stmt('SELECT id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,deleted_at FROM payment_allocations WHERE payment_id=?1',payment).first<{id:string;payment_id:string;invoice_id:string;currency:string;amount:number;invoice_status_after:string;created_at:string;updated_at:string;deleted_at:string|null}>();
  if(!row)throw Error('missing allocation fixture '+payment);return row;
}
function assertAllocationRefusal(err:unknown,label:string){
  if(err!==null)expect.soft(String(err),label+' rejection must be a financial guard, not a SQL/fixture error').toMatch(/billing_.*(?:immutable|conflict|append_only)|ledger_immutable/i);
  expect.soft(err!==null,label+' UPDATE must be refused').toBe(true);
}

// File-local fixtures only; remove references in the same order as Phase H tests.
// Teardown drops ONLY deletion guards; restore them in the atomic batch AND finally, including failures.
const tables=['expense_payments','expense_history','expenses','refunds','refund_approvals','credit_applications','payment_reversal_receipts','payment_allocation_reversals','payment_reversals','credit_ledger','credit_note_history','credit_notes','journal_lines','journal_entries','invoice_draft_history','invoice_draft_lines','invoice_drafts','invoice_issuances','payment_request_allocations','payment_requests','payment_allocations','invoice_lines','payments','invoices'];
type Trigger={name:string;sql:string;tbl_name:string};
const triggers=async()=>(await env.DB.prepare("SELECT name,sql,tbl_name FROM sqlite_master WHERE type='trigger' ORDER BY name").all<Trigger>()).results;
const sourceState=async()=>(await env.DB.prepare('SELECT code,active,updated_at FROM financial_source_types ORDER BY code').all<{code:string;active:number;updated_at:string}>()).results;
let baseline:Trigger[]=[],sources:Awaited<ReturnType<typeof sourceState>>=[];
beforeAll(async()=>{baseline=await triggers();sources=await sourceState();expect(baseline.length).toBeGreaterThan(0);});
async function restore(){
  const current=new Set((await triggers()).map(t=>t.name)),missing=baseline.filter(t=>!current.has(t.name));
  if(missing.length)await env.DB.batch(missing.map(t=>env.DB.prepare(t.sql)));
  expect(await triggers()).toEqual(baseline);
}
async function cleanCheck(){
  for(const t of tables)expect(await count('SELECT COUNT(*) AS n FROM '+t),'fixture isolation: '+t+' must be empty').toBe(0);
  expect(await sourceState()).toEqual(sources);expect(await triggers()).toEqual(baseline);
}
beforeEach(async()=>{await cleanCheck();try{await resetFamilies();}finally{await restore();}},timeout);
afterEach(async()=>{
  const guards=baseline.filter(t=>tables.includes(t.tbl_name)&&/BEFORE\s+DELETE\s+ON/i.test(t.sql));
  try{
    await env.DB.batch([...guards.map(t=>env.DB.prepare('DROP TRIGGER '+t.name)),...tables.map(t=>env.DB.prepare('DELETE FROM '+t)),...guards.map(t=>env.DB.prepare(t.sql))]);
  }finally{
    try{await env.DB.batch(sources.map(s=>stmt('UPDATE financial_source_types SET active=?2,updated_at=?3 WHERE code=?1',s.code,s.active,s.updated_at)));}
    finally{await restore();}
  }
  await cleanCheck();
},timeout);
async function enable(...types:string[]){
  for(const source_type of types){const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');if(s.active===0)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});}
}
let phone=100;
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
async function note(i:string,n:number){const d=await createCreditNote(ctx(),{invoice_id:i,amount:n,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});await confirmCreditNote(ctx(),d.credit_note_id);return d.credit_note_id;}
const line=(account_id:string,category_version_id:string|null,debit:number,credit:number)=>({account_id,category_version_id,currency:'USD',debit,credit,reverses_line_id:null});
function paymentPosting(id:string,posting_date:string,posting_kind='record',n=1){return {source_type:'payment',source_id:id,posting_kind,posting_date,currency:'USD',reversal_of:null,lines:[line('la_cash',null,n,0),line('la_receivable',null,0,n)]};}
async function legacyInvoice(f:string,n:number,start='2026-01-01',end='2026-02-01'){
  const id=ulid();await env.DB.batch([legacyInvoiceStmt(id,f,n,start,end)]);return id;
}
const legacyInvoiceStmt=(id:string,f:string,n:number,start:string,end:string)=>stmt("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,?3,?4,?3,'USD',?5,0,?5,'open',?6,?6,'user:u_admin')",id,f,start,end,n,at);

// Bulk fixtures: use actual FK/CHECK/INSERT/finalize guards, not mocks. Raw INSERTs omit only service audit/outbox.
// Batches of 8 logical records, each complete in its own batch; all IDs unique and all currency USD.
async function bulk(n:number,build:(i:number)=>D1PreparedStatement[],start=0){for(let from=start;from<n;from+=8){const batch:D1PreparedStatement[]=[];for(let i=from;i<Math.min(from+8,n);i++)batch.push(...build(i));await env.DB.batch(batch);}}
function journalStatements(id:string,type:string,source:string,kind:string,lines:ReturnType<typeof line>[]){
  return [stmt("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,'USD','draft',?6,'user:u_admin',?6)",id,type,source,kind,day,at),
    ...lines.map(l=>stmt("INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,created_at,created_by) VALUES(?1,?2,'USD',?3,?4,?5,?6,?7,'user:u_admin')",ulid(),id,l.account_id,l.category_version_id,l.debit,l.credit,at)),
    stmt("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1",id,at)];
}
function creditNoteStatements(i:string,n:number,lot:string){
  const id=ulid(),j=ulid();
  return [stmt("INSERT INTO credit_notes(id,invoice_id,amount,currency,reason_code,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,'USD','correction',?4,?5,'user:u_admin')",id,i,n,hash(),at),
    stmt("INSERT INTO credit_note_history(id,note_id,version,status,debt_reduction,credit_amount,created_at,created_by) VALUES(?1,?2,1,'draft',0,0,?3,'user:u_admin')",ulid(),id,at),
    ...journalStatements(j,'credit_note',id,'confirm',[line('la_returns','fv_returns_1',n,0),line('la_family_credit',null,0,n)]),
    stmt("INSERT INTO credit_ledger(id,source_type,source_id,origin_id,currency,amount,created_at,created_by) VALUES(?1,'credit_note',?2,NULL,'USD',?3,?4,'user:u_admin')",lot,id,n,at),
    stmt("INSERT INTO credit_note_history(id,note_id,version,status,debt_reduction,credit_amount,journal_id,created_at,created_by) VALUES(?1,?2,2,'confirmed',0,?3,?4,?5,'user:u_admin')",ulid(),id,n,j,at)];
}
async function paidOrigin(f:Fixture,n:number){await enable('invoice','payment','credit_note','credit_application');const i=await invoice(f,n),p=await paid(f.f,i.id,n);await backfill(p.payment_id);expect(await sourceIssues(env.DB,'payment',p.payment_id)).toEqual([]);return i;}
function applicationStatements(origin:string,i:string,fullyPaid:boolean){
  const id=ulid(),j=ulid();
  return [...journalStatements(j,'credit_application',id,'apply',[line('la_family_credit',null,1,0),line('la_receivable',null,0,1)]),
    stmt("INSERT INTO credit_ledger(id,source_type,source_id,origin_id,currency,amount,created_at,created_by) VALUES(?1,'credit_application',?2,?3,'USD',-1,?4,'user:u_admin')",ulid(),id,origin,at),
    stmt("INSERT INTO credit_applications(id,origin_id,invoice_id,amount,currency,journal_id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,1,'USD',?4,?5,?6,'user:u_admin')",id,origin,i,j,hash(),at),
    stmt('UPDATE invoices SET status=?2,updated_at=?3 WHERE id=?1',i,fullyPaid?'paid':'partial',at)];
}
function allocationStatements(f:string,i:string,fullyPaid:boolean){
  const p=ulid(),status=fullyPaid?'paid':'partial';
  return [stmt("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at,created_by) VALUES(?1,?2,'payment',1,'USD',?3,?4,?4,?3,?3,'user:u_admin')",p,f,at,hash()),
    stmt("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,'USD',1,?4,?5,?5,'user:u_admin')",ulid(),p,i,status,at),
    stmt('UPDATE invoices SET status=?2,updated_at=?3 WHERE id=?1',i,status,at)];
}
// Observe real D1 materialized row counts, without replacing results or weakening SQL. Used when the
// enclosing operation can reject for another valid reason (overlap) or must finish (privacy erasure).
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
const expenseFacts={category_code:'software',currency:'USD',amount:100,expense_date:day,payee_label:'Fictional supplier',description:'Fictional operational expense',receipt_ref:'fake_receipt'};
async function expense(){await enable('expense','journal_reversal');const e=await createExpense(ctx(),{expense:expenseFacts,idempotency_key:crypto.randomUUID()});return e.expense_id;}

describe('Accounting invariants — QA, safe behavior only',()=>{
  it('AUD-001 refuses generic reversal of a paid invoice journal',async()=>{
    await enable('invoice','payment','journal_reversal');const f=await fixture(),i=await invoice(f),p=await paid(f.f,i.id,1000);await backfill(p.payment_id);
    expect(await sourceIssues(env.DB,'invoice',i.id)).toEqual([]);
    expect(await stmt('SELECT status FROM invoices WHERE id=?1',i.id).first()).toEqual({status:'paid'});
    await expect.soft(reverseJournal(ctx(),{journal_id:i.journal,posting_date:day}),'AUD-001 generic reversal must refuse').rejects.toMatchObject({code:'conflict'});
    expect(await count('SELECT COUNT(*) AS n FROM journal_entries WHERE reversal_of=?1',i.journal),'AUD-001 reversal journals persisted').toBe(0);
  });
  it('AUD-002 uses only the true Cairo day at midnight including both DST transitions',async()=>{
    await enable('payment');
    // Egypt advances at local midnight Apr 24 (Apr 23 22:00Z) and ends DST at local midnight Oct 30 (Oct 29 21:00Z).
    // IANA Africa/Cairo is the production rule, not a fixed offset; SQL currently accepts either +2 or +3.
    const cases=[
      {instant:'2026-01-31T21:30:00.000Z',correct:'2026-01-31',wrong:'2026-02-01',offset:120},
      {instant:'2026-04-23T21:30:00.000Z',correct:'2026-04-23',wrong:'2026-04-24',offset:120},
      {instant:'2026-04-24T21:30:00.000Z',correct:'2026-04-25',wrong:'2026-04-24',offset:180},
      {instant:'2026-10-28T21:30:00.000Z',correct:'2026-10-29',wrong:'2026-10-28',offset:180},
      {instant:'2026-10-29T21:30:00.000Z',correct:'2026-10-29',wrong:'2026-10-30',offset:120}
    ];
    for(const c of cases){
      const label='AUD-002 '+c.instant,instant=new Date(c.instant);
      expect(cairoToday(instant),label+' IANA calendar day').toBe(c.correct);expect(offsetMinutes(instant.getTime(),'Africa/Cairo'),label+' IANA offset minutes').toBe(c.offset);
      // Each case has its own source invoice; wrong-date and correct-date receipts are separate facts.
      const f=await family(),i=await legacyInvoice(f,100),valid=await paid(f,i,1,c.instant),j=await backfill(valid.payment_id);
      expect(await stmt('SELECT posting_date FROM journal_entries WHERE id=?1',j.journal_id).first(),label+' normal adapter date').toEqual({posting_date:c.correct});
      expect(await sourceIssues(env.DB,'payment',valid.payment_id),label+' normal adapter reconciliation').toEqual([]);
      expect((await backfill(valid.payment_id)).journal_id,label+' exact backfill replay').toBe(j.journal_id);
      const wrong=await paid(f,i,1,c.instant);
      expect(await sourceIssues(env.DB,'payment',wrong.payment_id),label+' before posting').toEqual(['missing']);
      // Generic posting fixture: refuse the wrong date OR flag it as a reconciliation mismatch.
      // The normal adapter already uses IANA; this probes the independently stored journal's validation.
      const err=await capture(()=>postJournal(ctx(),paymentPosting(wrong.payment_id,c.wrong)));
      if(err!==null){
        expect.soft(safeRefusal(err),label+' wrong date refusal').toBe(true);
        expect.soft(await count("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='payment' AND source_id=?1",wrong.payment_id),label+' refused write persisted').toBe(0);
      }else{
        expect(await stmt("SELECT posting_date FROM journal_entries WHERE source_type='payment' AND source_id=?1",wrong.payment_id).first(),label+' wrong-date fixture persisted').toEqual({posting_date:c.wrong});
        expect.soft(await sourceIssues(env.DB,'payment',wrong.payment_id),label+' reconciliation must flag wrong Cairo day').toContain('amount_mismatch');
        await expect.soft(backfill(wrong.payment_id),label+' adapter replay must not accept wrong day').rejects.toMatchObject({code:'conflict'});
      }
    }
  },timeout);
  it('AUD-003 refuses moving a recorded allocation to ordinary or credited invoices',async()=>{
    await enable('invoice','payment','credit_note');const f=await fixture(),a=await invoice(f),b=await invoice(f,1000,'2026-02-01','2026-03-01'),c=await invoice(f,1000,'2026-03-01','2026-04-01');
    await note(c.id,100);
    // Prepare both independently before either update, so one failed invariant cannot poison the next setup.
    const p1=await paid(f.f,a.id,100),p2=await paid(f.f,a.id,100);await backfill(p1.payment_id);await backfill(p2.payment_id);
    expect(await stmt('SELECT status FROM invoices WHERE id=?1',b.id).first()).toEqual({status:'open'});
    expect(await count("SELECT COUNT(*) AS n FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=?1 AND h.status='confirmed'",c.id),'AUD-003 credited target setup').toBe(1);
    for(const {target,p,kind} of [{target:b.id,p:p1,kind:'ordinary target'},{target:c.id,p:p2,kind:'confirmed-credit-note target'}]){
      const label='AUD-003 '+kind,before=await allocationSnapshot(p.payment_id);
      expect(before,label+' original allocation').toMatchObject({invoice_id:a.id,amount:100,invoice_status_after:'partial'});
      const err=await capture(()=>run('UPDATE payment_allocations SET invoice_id=?2 WHERE id=?1',before.id,target));
      assertAllocationRefusal(err,label);
      expect.soft(await allocationSnapshot(p.payment_id),label+' immutable allocation snapshot').toEqual(before);
    }
  },timeout);
  it('AUD-004 preserves exact receipt replay even after a prohibited snapshot edit attempt',async()=>{
    await enable('invoice','payment');const f=await fixture(),i=await invoice(f),p=await paid(f.f,i.id,100);await backfill(p.payment_id);
    const expected={payment_id:p.payment_id,amount:p.amount,currency:p.currency,allocations:p.allocations},before=await allocationSnapshot(p.payment_id);
    expect(before,'AUD-004 initial snapshot').toMatchObject({invoice_id:i.id,amount:100,invoice_status_after:'partial'});
    expect(await record(ctx(),p.input),'AUD-004 unmodified replay control').toEqual(expected);
    const err=await capture(()=>run("UPDATE payment_allocations SET invoice_status_after='paid' WHERE id=?1",before.id));
    assertAllocationRefusal(err,'AUD-004 status snapshot');
    expect.soft(await allocationSnapshot(p.payment_id),'AUD-004 persisted allocation snapshot').toEqual(before);
    expect(await record(ctx(),p.input),'AUD-004 exact replay after attempted edit').toEqual(expected);
  });
  it('AUD-005 allows exact replay but refuses a second journal for a payment with another posting kind',async()=>{
    await enable('invoice','payment');const f=await fixture(),i=await invoice(f),p=await paid(f.f,i.id,1),j=await backfill(p.payment_id);
    expect((await postJournal(ctx(),paymentPosting(p.payment_id,day))).journal_id).toBe(j.journal_id);
    await expect.soft(postJournal(ctx(),paymentPosting(p.payment_id,day,'record_again')),'AUD-005 distinct kind for same source').rejects.toMatchObject({code:'conflict'});
    expect(await count("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='payment' AND source_id=?1",p.payment_id),'AUD-005 source journal count').toBe(1);
  });
  it('AUD-012 returns no internal key hashes in credit note details',async()=>{
    await enable('invoice','credit_note');const f=await fixture(),i=await invoice(f),n=await note(i.id,100),r=await readCreditNote(ctx(),n);
    expect(r).toMatchObject({id:n,amount:100,currency:'USD',status:'confirmed'});
    expect(r).not.toHaveProperty('idempotency_key_hash');
  });
  it('AUD-013 policy gate: accepts correction but rejects a synthetic phone-like reason code',async()=>{
    const first=await expense();await confirmExpense(ctx(),{expense_id:first,expected_version:1,deferral_reason:null});
    const good=await voidExpense(ctx(),{expense_id:first,expected_version:2,reason_code:'correction'});if(!good.journal_id)throw Error('fixture reversal missing');
    const detail=await readLedgerJournal(ctx(),good.journal_id);expect(detail.source.history).toEqual(expect.arrayContaining([expect.objectContaining({reason_code:'correction'})]));
    const second=await expense();await confirmExpense(ctx(),{expense_id:second,expected_version:1,deferral_reason:null});
    // No reason catalog is approved yet. This is a proposed privacy/operational acceptance gate.
    // The existing syntax-only validator should already reject a code containing spaces.
    await expect(voidExpense(ctx(),{expense_id:second,expected_version:2,reason_code:'not a code'})).rejects.toMatchObject({code:'validation'});
    const fake='2025550199',err=await capture(()=>voidExpense(ctx(),{expense_id:second,expected_version:2,reason_code:fake}));
    expect.soft(safeRefusal(err),'unapproved numeric reason').toBe(true);
    expect(await count('SELECT COUNT(*) AS n FROM expense_history WHERE expense_id=?1 AND reason_code=?2',second,fake),'AUD-013 numeric reason persisted').toBe(0);
  });
  it('AUD-014 P01 policy gate: restricts reads and refuses synthetic personal text before immutable storage',async()=>{
    const id=await expense(),c=await confirmExpense(ctx(),{expense_id:id,expected_version:1,deferral_reason:null});if(!c.journal_id)throw Error('fixture journal missing');
    expect((await readExpense(ctx(),id)).expense.description).toBe(expenseFacts.description);
    await expect(readExpenseDraft(ctx(sales),id)).rejects.toMatchObject({code:'forbidden'});
    const detail=await readLedgerJournal(ctx(),c.journal_id);expect(JSON.stringify(detail)).not.toContain(expenseFacts.description);expect(JSON.stringify(detail)).not.toContain(expenseFacts.receipt_ref);
    // P01 acceptance gate, not a claim of a complete PII detector: example.test is fictional.
    const fake='fictional.person@example.test',err=await capture(()=>createExpense(ctx(),{expense:{...expenseFacts,description:fake},idempotency_key:crypto.randomUUID()}));
    expect.soft(safeRefusal(err),'P01 synthetic personal text must not enter history').toBe(true);
    expect(await count('SELECT COUNT(*) AS n FROM expense_history WHERE description=?1',fake),'AUD-014 synthetic personal text persisted').toBe(0);
  });
  it('AUD-015 applies the admin discount cap to legacy issueInvoice as well as drafts',async()=>{
    const f=await fixture();
    await expect(createInvoiceDraft(ctx(),body(f,1000,'2026-01-01','2026-02-01',900)),'AUD-015 draft cap control').rejects.toMatchObject({code:'validation',message:'invoice discount cap exceeded'});
    const input={family_id:f.f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-01',currency:'USD',subtotal:1000,discount_total:900,total:100,idempotency_key:crypto.randomUUID(),lines:[{subscription_id:f.sub,currency:'USD',amount:1000,discount_amount:900}]};
    // A valid legacy issuance at the provisional 20% default is an independent positive control.
    // No overlap with the 90% attempt; do not mistake a blanket refusal for cap enforcement.
    const valid={...input,period_start:'2026-02-01',period_end:'2026-03-01',due_date:'2026-02-01',discount_total:200,total:800,idempotency_key:crypto.randomUUID(),lines:[{subscription_id:f.sub,currency:'USD',amount:1000,discount_amount:200}]};
    const ok=await issueInvoice(ctx(),valid);
    expect(await stmt('SELECT total,discount_total FROM invoices WHERE id=?1',ok.invoice_id).first(),'AUD-015 legacy valid 20% control').toEqual({total:800,discount_total:200});
    const err=await capture(()=>issueInvoice(ctx(),input));expect.soft(safeRefusal(err),'AUD-015 legacy 90% refusal').toBe(true);
    if(err instanceof ApiError)expect.soft(err.message,'AUD-015 reason for refusal').toMatch(/discount|cap/i);
    expect(await count('SELECT COUNT(*) AS n FROM invoices WHERE family_id=?1 AND period_start=?2',f.f,input.period_start),'AUD-015 over-cap invoices persisted').toBe(0);
  });
  it('AUD-006 bounds family credit lots at 500 and conflicts clearly at 501',async()=>{
    const f=await fixture(),i=await paidOrigin(f,501),lots=Array.from({length:501},()=>ulid());
    await bulk(500,k=>creditNoteStatements(i.id,1,lots[k]!));
    expect((await readFamilyCredit(ctx(),{family_id:f.f,currency:'USD'})).lots).toHaveLength(500);
    await bulk(501,k=>creditNoteStatements(i.id,1,lots[k]!),500);
    expect(await count('SELECT COUNT(*) AS n FROM credit_balance_lots WHERE family_id=?1 AND currency=\'USD\'',f.f)).toBe(501);
    await assertSize('AUD-006 family lots',sql=>/FROM credit_balance_lots WHERE family_id/i.test(sql),db=>readFamilyCredit(ctx(admin,db),{family_id:f.f,currency:'USD'}));
  },timeout);
  it('AUD-007 bounds origin history at 500 and conflicts clearly at 501 including the origin',async()=>{
    const f=await fixture(),src=await paidOrigin(f,501),n=await note(src.id,501),lot=await stmt("SELECT id FROM credit_ledger WHERE source_type='credit_note' AND source_id=?1 AND origin_id IS NULL",n).first<{id:string}>();if(!lot)throw Error('fixture origin missing');
    const target=await invoice(f,501,'2026-02-01','2026-03-01');
    await bulk(499,()=>applicationStatements(lot.id,target.id,false));
    expect((await readCreditOrigin(ctx(),lot.id)).entries).toHaveLength(500);
    await bulk(500,()=>applicationStatements(lot.id,target.id,false),499);
    expect(await count('SELECT COUNT(*) AS n FROM credit_ledger WHERE id=?1 OR origin_id=?1',lot.id)).toBe(501);
    await assertSize('AUD-007 origin history',sql=>/FROM credit_ledger WHERE id=\?1 OR origin_id/i.test(sql),db=>readCreditOrigin(ctx(admin,db),lot.id));
  },timeout);
  it('AUD-008 bounds both confirmed note and credit application lists per invoice at 500',async()=>{
    const f=await fixture(),src=await paidOrigin(f,501),target=await invoice(f,501,'2026-02-01','2026-03-01'),lots=Array.from({length:501},()=>ulid());
    await bulk(500,k=>creditNoteStatements(src.id,1,lots[k]!));
    await bulk(500,k=>applicationStatements(lots[k]!,target.id,false));
    expect((await readInvoiceCredit(ctx(),src.id)).notes).toHaveLength(500);expect((await readInvoiceCredit(ctx(),target.id)).applications).toHaveLength(500);
    await bulk(501,k=>creditNoteStatements(src.id,1,lots[k]!),500);await bulk(501,k=>applicationStatements(lots[k]!,target.id,true),500);
    expect(await count("SELECT COUNT(*) AS n FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=?1 AND h.status='confirmed'",src.id)).toBe(501);
    expect(await count('SELECT COUNT(*) AS n FROM credit_applications WHERE invoice_id=?1',target.id)).toBe(501);
    const noteRead=(sql:string)=>/FROM credit_notes n JOIN credit_note_history h/i.test(sql)&&/ORDER BY n.id/i.test(sql),applicationRead=(sql:string)=>/FROM credit_applications WHERE invoice_id/i.test(sql)&&/ORDER BY id/i.test(sql);
    await assertSize('AUD-008 confirmed notes',noteRead,db=>readInvoiceCredit(ctx(admin,db),src.id));
    await assertSize('AUD-008 credit applications',applicationRead,db=>readInvoiceCredit(ctx(admin,db),target.id));
  },timeout);
  it('AUD-009 bounds recorded invoice payment details at 500 and conflicts clearly at 501',async()=>{
    const f=await family(),i=await legacyInvoice(f,501);
    // Direct header-only legacy invoice and distinct valid payments; no journal required by this read.
    await bulk(500,()=>allocationStatements(f,i,false));expect((await readConfirmedInvoicePayments(ctx(),i)).payments).toHaveLength(500);
    await bulk(501,()=>allocationStatements(f,i,true),500);expect(await count('SELECT COUNT(*) AS n FROM payment_allocations WHERE invoice_id=?1',i)).toBe(501);
    await assertSize('AUD-009 invoice payments',sql=>/FROM payment_allocations a JOIN payments p/i.test(sql)&&/ORDER BY a.id/i.test(sql),db=>readConfirmedInvoicePayments(ctx(admin,db),i));
  },timeout);
  it('AUD-010 rejects overlapping issuance without materializing 501 historical invoice IDs',async()=>{
    await enable('invoice');const f=await fixture(),d=await createInvoiceDraft(ctx(),body(f));
    // Historical legacy headers, intentionally overlapping (not possible through issueInvoice).
    // No guard disabled. A real conflict is expected anyway, so check the actual read size separately.
    await bulk(501,()=>[legacyInvoiceStmt(ulid(),f.f,1,'2026-01-01','2026-02-01')]);
    expect(await count('SELECT COUNT(*) AS n FROM invoices WHERE family_id=?1',f.f)).toBe(501);
    const observed=observeReads(sql=>/SELECT\s+i\.id\s+FROM\s+invoices\s+i\s+WHERE/i.test(sql));
    await expect(confirmInvoiceDraft(ctx(admin,observed.db),{draft_id:d.draft_id})).rejects.toMatchObject({code:'conflict'});
    // A LIMIT 501 sentinel is valid for rejecting oversize; an unbounded read of 501 is not.
    assertBoundedReads('AUD-010 overlap IDs',observed.reads);
    expect(await count('SELECT COUNT(*) AS n FROM invoices WHERE family_id=?1',f.f)).toBe(501);
  },timeout);
  it('AUD-011 handles 501 billing erasure targets in bounded reads without leaving notes behind',async()=>{
    const f=await family(),i=await legacyInvoice(f,1000);
    // Direct valid request lifecycle, distinct UUID hashes, no reservation and no financial posting.
    await bulk(501,()=>{const r=ulid();return [
      stmt("INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,status,created_at,created_by,updated_at) VALUES(?1,?2,1,'USD',?3,?4,?4,'pending',?3,'user:u_sales',?3)",r,f,at,hash()),
      stmt("INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,'USD',1,?4,'user:u_sales',?4)",ulid(),r,i,at),
      stmt("UPDATE payment_requests SET status='rejected',decided_by='user:u_admin',decided_at=?2,reason_code='other',reason_note='Fictional QA note',updated_at=?2 WHERE id=?1",r,at)];});
    expect(await count('SELECT COUNT(*) AS n FROM payment_requests WHERE family_id=?1 AND reason_note IS NOT NULL',f)).toBe(501);
    // Simulate the persisted anonymized parent state immediately before the Billing event handler.
    // Only this fictional family marker is written; the test is not the Families erasure integration test.
    await run("UPDATE families SET parent_name=NULL,email=NULL,state_city=NULL,notes=NULL,next_step='[REDACTED]',priority_suggested_reason=NULL,contact_opt_out=1,contact_opt_out_at=?2,anonymized_at=?2,updated_at=?2 WHERE id=?1",f,at);
    const observed=observeReads(sql=>/SELECT\s+id\s+FROM\s+payment_requests\b/i.test(sql)&&/reason_note\s+IS\s+NOT\s+NULL/i.test(sql));
    const tx=new TxImpl({db:env.DB,module:def,actor:'user:u_owner',now:()=>now,runtimeCommitOnly:true});
    await onFamilyAnonymized({id:ulid(),name:'family.anonymized',payload:{familyId:f},emittedBy:'user:u_owner',at,attempts:0},{env:{...env,DB:observed.db},tx,now});
    await tx.commitByRuntime();
    expect(await count('SELECT COUNT(*) AS n FROM payment_requests WHERE family_id=?1 AND reason_note IS NOT NULL',f)).toBe(0);
    assertBoundedReads('AUD-011 erasure targets',observed.reads);
  },timeout);
});

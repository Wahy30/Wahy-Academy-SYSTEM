// AUD-006–009 — real D1 boundary probes ported from 3642ef9; fictional data only.
import { seedUsdEgpRate } from './support/fx';
import { env } from 'cloudflare:test';
import { afterEach,beforeAll,beforeEach,describe,expect,it } from 'vitest';
import { ApiError,type Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft,readConfirmedInvoicePayments } from '../src/modules/billing/invoice-lifecycle';
import { createCreditNote,confirmCreditNote,readFamilyCredit } from '../src/modules/billing/credit-notes';
import { readCreditOrigin,readInvoiceCredit } from '../src/modules/billing/credit-applications';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';

const at='2026-11-15T12:00:00.000Z',now=new Date(at),day='2026-11-15',timeout=120000;
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{
  return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};
}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const hash=()=>crypto.randomUUID().replace(/-/g,'').repeat(2);
async function count(sql:string,...args:unknown[]){const r=await stmt(sql,...args).first<{n:number}>();if(!r||!Number.isSafeInteger(r.n))throw Error('invalid fixture count');return r.n;}
async function capture(f:()=>Promise<unknown>){try{await f();return null;}catch(e){return e;}}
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
beforeEach(async()=>{await cleanCheck();try{await resetFamilies();await seedUsdEgpRate(env.DB);}finally{await restore();}},timeout);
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
async function note(i:string,n:number){const d=await createCreditNote(ctx(),{invoice_id:i,amount:n,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});await confirmCreditNote(ctx(owner),d.credit_note_id);return d.credit_note_id;}
const line=(account_id:string,category_version_id:string|null,debit:number,credit:number)=>({account_id,category_version_id,currency:'USD',debit,credit,reverses_line_id:null});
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

describe('AUD-006–009: bounded accounting details',()=>{
  it('AUD-006 bounds family credit lots at 500 and conflicts clearly at 501',async()=>{
    const f=await fixture(),i=await paidOrigin(f,501),lots=Array.from({length:501},()=>ulid());
    await bulk(500,k=>creditNoteStatements(i.id,1,lots[k]!));
    const detail=await readFamilyCredit(ctx(),{family_id:f.f,currency:'USD'});expect(detail.lots).toHaveLength(500);expect(detail.balance).toBe(500);
    await expect(readFamilyCredit(ctx(sales),{family_id:f.f,currency:'USD'})).rejects.toMatchObject({code:'forbidden'});
    await bulk(501,k=>creditNoteStatements(i.id,1,lots[k]!),500);
    expect(await count('SELECT COUNT(*) AS n FROM credit_balance_lots WHERE family_id=?1 AND currency=\'USD\'',f.f)).toBe(501);
    await assertSize('AUD-006 family lots',sql=>/FROM credit_balance_lots WHERE family_id/i.test(sql),db=>readFamilyCredit(ctx(admin,db),{family_id:f.f,currency:'USD'}));
    expect(await stmt("SELECT SUM(balance) AS balance FROM credit_balance_lots WHERE family_id=?1 AND currency='USD'",f.f).first()).toEqual({balance:501});
  },timeout);
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('AUD-007 bounds origin history at 500 and conflicts clearly at 501 including the origin',async()=>{
    const f=await fixture(),src=await paidOrigin(f,501),n=await note(src.id,501),lot=await stmt("SELECT id FROM credit_ledger WHERE source_type='credit_note' AND source_id=?1 AND origin_id IS NULL",n).first<{id:string}>();if(!lot)throw Error('fixture origin missing');
    const target=await invoice(f,501,'2026-02-01','2026-03-01');
    await bulk(499,()=>applicationStatements(lot.id,target.id,false));
    const detail=await readCreditOrigin(ctx(),lot.id);expect(detail.entries).toHaveLength(500);expect(detail.lot.balance).toBe(2);
    await expect(readCreditOrigin(ctx(sales),lot.id)).rejects.toMatchObject({code:'forbidden'});
    await bulk(500,()=>applicationStatements(lot.id,target.id,false),499);
    expect(await count('SELECT COUNT(*) AS n FROM credit_ledger WHERE id=?1 OR origin_id=?1',lot.id)).toBe(501);
    await assertSize('AUD-007 origin history',sql=>/FROM credit_ledger WHERE id=\?1 OR origin_id/i.test(sql),db=>readCreditOrigin(ctx(admin,db),lot.id));
    expect(await stmt('SELECT balance FROM credit_balance_lots WHERE id=?1',lot.id).first()).toEqual({balance:1});
  },timeout);
  it('AUD-008 bounds both confirmed note and credit application lists per invoice at 500',async()=>{
    const f=await fixture(),src=await paidOrigin(f,501),target=await invoice(f,501,'2026-02-01','2026-03-01'),lots=Array.from({length:501},()=>ulid());
    await bulk(500,k=>creditNoteStatements(src.id,1,lots[k]!));
    await bulk(500,k=>applicationStatements(lots[k]!,target.id,false));
    const sourceDetail=await readInvoiceCredit(ctx(),src.id),targetDetail=await readInvoiceCredit(ctx(),target.id);
    expect(sourceDetail.notes).toHaveLength(500);expect(sourceDetail.outstanding).toBe(0);expect(targetDetail.applications).toHaveLength(500);expect(targetDetail.settled).toBe(500);expect(targetDetail.outstanding).toBe(1);
    await expect(readInvoiceCredit(ctx(sales),target.id)).rejects.toMatchObject({code:'forbidden'});
    await bulk(501,k=>creditNoteStatements(src.id,1,lots[k]!),500);await bulk(501,k=>applicationStatements(lots[k]!,target.id,true),500);
    expect(await count("SELECT COUNT(*) AS n FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=?1 AND h.status='confirmed'",src.id)).toBe(501);
    expect(await count('SELECT COUNT(*) AS n FROM credit_applications WHERE invoice_id=?1',target.id)).toBe(501);
    const noteRead=(sql:string)=>/FROM credit_notes n JOIN credit_note_history h/i.test(sql)&&/ORDER BY n.id/i.test(sql),applicationRead=(sql:string)=>/FROM credit_applications WHERE invoice_id/i.test(sql)&&/ORDER BY id/i.test(sql);
    await assertSize('AUD-008 confirmed notes',noteRead,db=>readInvoiceCredit(ctx(admin,db),src.id));
    await assertSize('AUD-008 credit applications',applicationRead,db=>readInvoiceCredit(ctx(admin,db),target.id));
    expect(await stmt('SELECT status FROM invoices WHERE id=?1',target.id).first()).toEqual({status:'paid'});
  },timeout);
  it('AUD-009 bounds recorded invoice payment details at 500 and conflicts clearly at 501',async()=>{
    const f=await family(),i=await legacyInvoice(f,501);
    // Direct header-only legacy invoice and distinct valid payments; no journal required by this read.
    await bulk(500,()=>allocationStatements(f,i,false));const detail=await readConfirmedInvoicePayments(ctx(),i);expect(detail.payments).toHaveLength(500);expect(detail.invoice).toMatchObject({status:'partial',total:501});
    expect(detail.payments).toEqual(Array.from({length:500},()=>expect.objectContaining({allocated_amount:1,effective_allocated_amount:1,reversal_id:null,reversal_mode:null})));
    await expect(readConfirmedInvoicePayments(ctx(sales),i)).rejects.toMatchObject({code:'forbidden'});
    await bulk(501,()=>allocationStatements(f,i,true),500);expect(await count('SELECT COUNT(*) AS n FROM payment_allocations WHERE invoice_id=?1',i)).toBe(501);
    await assertSize('AUD-009 invoice payments',sql=>/FROM payment_allocations a JOIN payments p/i.test(sql)&&/ORDER BY a.id/i.test(sql),db=>readConfirmedInvoicePayments(ctx(admin,db),i));
    expect(await stmt('SELECT status FROM invoices WHERE id=?1',i).first()).toEqual({status:'paid'});
  },timeout);
});

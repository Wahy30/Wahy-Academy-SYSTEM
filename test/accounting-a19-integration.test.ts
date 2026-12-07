// A19: actual versioned-close races, authorized historical backfill, event replay, reports and reversal. Fictional data.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Equal receipts in this older scenario are intentional; acknowledge only the specified writes.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createRequest,decide } from '../src/modules/billing/requests';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { backfillLedgerSource,reconcileLedger } from '../src/modules/billing/ledger-reconciliation';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { onLedgerPaymentRecorded,sourceIssues } from '../src/modules/billing/ledger-legacy';
import { readLedgerJournal,readLedgerReport } from '../src/modules/billing/ledger-reports';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const jan='2026-01-15T12:00:00.000Z',at='2026-03-10T12:00:00.000Z',late='2026-01-31T21:30:00.000Z',now=new Date(at);
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const snapshot=()=>Promise.all(['invoices','payments','payment_allocations','payment_requests','payment_request_allocations','payment_posting_deferrals','journal_entries','journal_lines','period_lock_actions','payment_reversals','payment_reversal_receipts','audit_log','events'].map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
async function active(source_type:string,on=true){
 const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');
 if(s.active!==Number(on))await setFinancialSourceActive(ctx(owner),{source_type,active:on,expected_updated_at:s.updated_at});
}
const close=(period:string)=>changePeriodLock(ctx(owner),{period,action:'close',expected_version:0,expected_locked:false});
async function fixture(){
 const f=(await createCard('+12025550194')).family.id,t=ulid(),child=ulid(),sub=ulid();
 await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake teacher','male',600,?2,?2)",t,jan);
 await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake child',?3,?3)",child,f,jan);
 await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,jan);
 const discount={mode:'amount',value:0},d=await createInvoiceDraft(ctx(admin,env.DB,new Date(jan)),{family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-01',currency:'USD',discount,lines:[{subscription_id:sub,currency:'USD',amount:1000,discount}]});
 const i=(await confirmInvoiceDraft(ctx(admin,env.DB,new Date(jan)),{draft_id:d.draft_id})).invoice_id;
 return {f,i};
}
const input=(f:string,i:string)=>({family_id:f,amount:100,currency:'USD',paid_at:late,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i,amount:100}]});
async function journal(id:string){const j=await stmt("SELECT id,posting_date FROM journal_entries WHERE source_type='payment' AND source_id=?1 AND status='posted'",id).first<{id:string;posting_date:string}>();if(!j)throw Error('missing payment journal');return j;}
async function replayEvent(f:string,id:string){
 const tx=new TxImpl({db:env.DB,module:def,actor:'handler:billing.onLedgerPaymentRecorded',now:()=>now,runtimeCommitOnly:true});
 await onLedgerPaymentRecorded({id:ulid(),name:'payment.recorded',payload:{paymentId:id,familyId:f,amountMinor:100,currency:'USD'},emittedBy:'user:u_admin',at,attempts:0},{env,tx,now});await tx.commitByRuntime();
}
async function race(period:string,operation:(db:D1Database)=>Promise<unknown>){
 const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let settled:Awaited<ReturnType<typeof snapshot>>|undefined;
 proxy.batch=async stmts=>{await close(period);settled=await snapshot();return real.batch(stmts);};
 await expect(operation(proxy)).rejects.toMatchObject({code:'conflict'});expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
}
it('A19 versioned close wins races; retry, historical backfill, event, reports and reversal preserve evidence',async()=>{
 await resetFamilies();for(const s of ['invoice','payment','payment_reversal'])await active(s);
 const {f,i}=await fixture(),v=input(f,i);
 // Normal receipt was planned for January, but the real owner close wins first.
 await race('2026-01',db=>record(ctx(admin,db),v));
 const p=await record(ctx(),v),j=await journal(p.payment_id);expect(j.posting_date).toBe('2026-02-01');
 const action=await stmt("SELECT id FROM period_lock_actions WHERE period='2026-01' AND version=1").first<{id:string}>();
 expect(await stmt('SELECT period_lock_action_id,original_date FROM payment_posting_deferrals WHERE payment_id=?1',p.payment_id).first()).toEqual({period_lock_action_id:action!.id,original_date:'2026-01-31'});
 // Scope regression: a deferred receipt does not itself freeze its allocations (A06 remains open).
 const allocation=await stmt('SELECT id,invoice_id,amount,currency,invoice_status_after FROM payment_allocations WHERE payment_id=?1',p.payment_id).first<{id:string;invoice_id:string;amount:number;currency:string;invoice_status_after:string}>();
 expect(allocation).toMatchObject({invoice_id:i,amount:100,currency:'USD',invoice_status_after:'partial'});if(!allocation)throw Error('missing deferred allocation');
 const evidence=await stmt('SELECT * FROM payment_posting_deferrals WHERE payment_id=?1',p.payment_id).first(),receipt=await stmt('SELECT * FROM payments WHERE id=?1',p.payment_id).first(),lines=(await stmt('SELECT * FROM journal_lines WHERE entry_id=?1 ORDER BY id',j.id).all()).results;
 try{
   await run('UPDATE payment_allocations SET amount=99 WHERE id=?1',allocation.id);
   expect(await sourceIssues(env.DB,'payment',p.payment_id)).toContain('invalid_source');
   expect(await stmt('SELECT * FROM payment_posting_deferrals WHERE payment_id=?1',p.payment_id).first()).toEqual(evidence);
   expect(await stmt('SELECT * FROM payments WHERE id=?1',p.payment_id).first()).toEqual(receipt);
   expect((await stmt('SELECT * FROM journal_lines WHERE entry_id=?1 ORDER BY id',j.id).all()).results).toEqual(lines);
 }finally{await run('UPDATE payment_allocations SET amount=?2 WHERE id=?1',allocation.id,allocation.amount);}
 expect(await sourceIssues(env.DB,'payment',p.payment_id)).toEqual([]);
 expect(await record(ctx(),v)).toEqual(p);
 // Another close wins while a different user confirms a pending request.
 const request=await createRequest(ctx(),input(f,i));
 await race('2026-02',db=>decide(ctx(owner,db),request.request_id,{decision:'confirm',duplicate_ack:true}));
 expect(await stmt('SELECT status,confirmed_payment_id FROM payment_requests WHERE id=?1',request.request_id).first()).toEqual({status:'pending',confirmed_payment_id:null});
 const confirmed=await decide(ctx(owner),request.request_id,{decision:'confirm',duplicate_ack:true}),q=confirmed.confirmed_payment_id!;
 expect((await journal(q)).posting_date).toBe('2026-03-01');
 // Legacy receipt made with disabled source: the event cannot authorize a deferral, but admin backfill can.
 await active('payment',false);const historical=await record(ctx(),{...input(f,i),duplicate_ack:true});await active('payment');
 expect(await sourceIssues(env.DB,'payment',historical.payment_id)).toEqual(['missing']);
 const before=await snapshot();await expect(replayEvent(f,historical.payment_id)).rejects.toMatchObject({code:'conflict'});await expect(backfillLedgerSource(ctx(sales),{source_type:'payment',source_id:historical.payment_id})).rejects.toMatchObject({code:'forbidden'});expect(await snapshot()).toEqual(before);
 const posted=await backfillLedgerSource(ctx(),{source_type:'payment',source_id:historical.payment_id});expect(posted.inserted).toBe(true);expect((await journal(historical.payment_id)).posting_date).toBe('2026-03-01');
 const stable=await snapshot();for(const id of [p.payment_id,q,historical.payment_id]){await replayEvent(f,id);expect(await backfillLedgerSource(ctx(),{source_type:'payment',source_id:id})).toEqual({journal_id:(await journal(id)).id,inserted:false});}
 expect(await record(ctx(),v)).toEqual(p);expect(await snapshot()).toEqual(stable);
 const detail=await readLedgerJournal(ctx(),j.id);expect(detail.source.document).toMatchObject({paid_at:late,created_at:at});expect(detail.source.history).toEqual([expect.objectContaining({original_date:'2026-01-31',posting_date:'2026-02-01',reason_code:'closed_period_late_receipt'})]);
 const report=async(start:string,end:string)=>readLedgerReport(ctx(),{kind:'cash_movements',currency:'USD',period_start:start,period_end:end,limit:100,after:null});
 expect((await report('2026-01-01','2026-01-31')).total.cash_in).toBe(0);
 const feb=await report('2026-02-01','2026-02-28');expect(feb.total.cash_in).toBe(100);expect(feb.rows.flatMap(r=>r.lines)).toEqual([expect.objectContaining({receipt_paid_at:late,receipt_created_at:at,posting_date:'2026-02-01',payment_deferral_reason:'closed_period_late_receipt'})]);
 // Reversal checks the actual journal period, not the original receipt month.
 const rev=(payment_id:string)=>({payment_id,currency:'USD',mode:'cash_correction',reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:crypto.randomUUID()});
 await expect(reversePayment(ctx(owner),rev(p.payment_id))).rejects.toMatchObject({code:'conflict',message:'original payment period locked or unavailable'});
 // Simulate disagreement from the independent SQL calendar read, without mutating stored data or guards.
 const real=env.DB,calendarDrift=Object.create(real) as D1Database;
 let calendarRead=false;
 calendarDrift.prepare=(sql:string)=>{if(sql.startsWith('SELECT original_date,posting_date,valid,deferred_journal_id FROM ledger_payment_posting_dates ')){calendarRead=true;return real.prepare(sql.replace('SELECT original_date,','SELECT date(original_date,\'+1 day\') AS original_date,'));}return real.prepare(sql);};
 const beforeDrift=await snapshot();await expect(reversePayment(ctx(admin,calendarDrift),rev(q))).rejects.toMatchObject({code:'conflict',message:'original payment period locked or unavailable'});expect(calendarRead).toBe(true);expect(await snapshot()).toEqual(beforeDrift);
 const r=await reversePayment(ctx(admin),rev(q));expect(await stmt('SELECT posting_date FROM journal_entries WHERE id=?1',r.journal_id).first()).toEqual({posting_date:'2026-03-10'});
 // March 31 UTC is already April 1 in Cairo. Reverse the other March-posted deferral in April.
 const boundary=new Date('2026-03-31T22:30:00.000Z'),boundaryInput=rev(historical.payment_id),priorEvidence=await stmt('SELECT * FROM payment_posting_deferrals WHERE payment_id=?1',historical.payment_id).first();
 const later=await reversePayment(ctx(owner,env.DB,boundary),boundaryInput);
 expect(await stmt('SELECT posting_date FROM journal_entries WHERE id=?1',later.journal_id).first()).toEqual({posting_date:'2026-04-01'});
 expect(await stmt('SELECT * FROM payment_posting_deferrals WHERE payment_id=?1',historical.payment_id).first()).toEqual(priorEvidence);
 expect((await journal(historical.payment_id)).posting_date).toBe('2026-03-01');
 const boundaryStable=await snapshot();expect(await reversePayment(ctx(owner,env.DB,new Date('2026-05-02T12:00:00.000Z')),boundaryInput)).toEqual(later);expect(await snapshot()).toEqual(boundaryStable);
  // قرار ٧ ديسمبر ٢٠٢٦: القراءة مبقتش بتعيد الحساب — إعادة الحساب فعل صريح، فالتست بينداها بنفسه قبل ما يقرا.
 await recomputeAll(env.DB);
 expect((await reconcileLedger(ctx(),{limit:100,after:null})).issues).toEqual([]);
 // Reopening the receipt month later does not invalidate or move an authorized historical deferral.
 // إعادة الفتح هنا لازم تكون لاحق فعليًا: الساعة مجمّدة فكل الإجراءات بنفس المللي ثانية، والتست بيقول «لاحقًا».
 await changePeriodLock(ctx(owner,env.DB,new Date('2026-03-11T12:00:00.000Z')),{period:'2026-01',action:'reopen',expected_version:1,expected_locked:true});
 expect(await sourceIssues(env.DB,'payment',p.payment_id)).toEqual([]);expect((await journal(p.payment_id)).posting_date).toBe('2026-02-01');
 expect(await close('2026-03')).toMatchObject({locked:true});
},120000);

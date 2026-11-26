// Phase D1 fictional fixtures; unconfirmed, reviewed by ChatGPT only.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft,DISCOUNT_CAP_KEY,OWNER_DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft,voidConfirmedInvoice,returnInvoiceToDraft,readConfirmedInvoicePayments } from '../src/modules/billing/invoice-lifecycle';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { reconcileLedger,backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { ulid } from '../src/shared/ulid';
import { createCreditNote,confirmCreditNote,cancelCreditNote,readFamilyCredit,readCreditNote,CREDIT_REASON_KEY } from '../src/modules/billing/credit-notes';
import { reversePayment,readPaymentReversal } from '../src/modules/billing/payment-reversals';
import { applyCredit,readCreditOrigin,readInvoiceCredit } from '../src/modules/billing/credit-applications';
import { createRefundApproval,recordRefund,REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { createCard,resetFamilies } from './support/families-harness';

const at='2026-01-15T12:00:00.000Z',now=new Date(at);
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=owner,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};}
const run=(sql:string,...params:unknown[])=>env.DB.prepare(sql).bind(...params).run();
const rows=async(table:string)=>(await env.DB.prepare('SELECT * FROM '+table+' ORDER BY id').all()).results;
const snapshot=()=>Promise.all(['payment_reversals','payment_allocation_reversals','payment_reversal_receipts','credit_applications','refunds','refund_approvals','credit_notes','credit_note_history','credit_ledger','invoice_drafts','invoice_draft_lines','invoice_draft_history','invoices','invoice_lines','invoice_issuances','payments','payment_allocations','journal_entries','journal_lines','period_lock_actions','audit_log','events'].map(rows));
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
const deleteOrder=['refunds','refund_approvals','credit_applications','payment_reversal_receipts','payment_allocation_reversals','payment_reversals','credit_ledger','credit_note_history','credit_notes','journal_lines','journal_entries','period_lock_actions','period_locks','invoice_draft_history','invoice_draft_lines','invoice_drafts','invoice_issuances','payment_allocations','invoice_lines','payments','invoices'];
const guards=['billing_refunds_no_delete','billing_refund_approvals_no_delete','billing_credit_applications_no_delete','billing_payment_reversal_receipts_no_delete','billing_payment_allocation_reversals_no_delete','billing_payment_reversals_no_delete','billing_credit_ledger_no_delete','billing_credit_note_history_no_delete','billing_credit_notes_no_delete','ledger_journal_lines_no_delete','ledger_journal_entries_no_delete','ledger_period_actions_no_delete','ledger_period_locks_no_delete','billing_draft_history_no_delete','billing_draft_lines_no_delete','billing_draft_no_delete','billing_issuance_no_delete'];
async function cleanup(){
  const db=env.DB,defs=await Promise.all(guards.map(n=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(defs.some(d=>!d?.sql))throw Error('missing test cleanup guard');
  await db.batch([...guards.map(n=>db.prepare('DROP TRIGGER '+n)),...deleteOrder.map(t=>db.prepare('DELETE FROM '+t)),...defs.map(d=>db.prepare(d!.sql)),db.prepare("UPDATE financial_source_types SET active=0,updated_at='2026-01-01T00:00:00.000Z' WHERE code IN ('invoice','payment','journal_reversal','credit_note','payment_reversal','credit_application','refund')"),db.prepare('DELETE FROM settings WHERE key IN (?1,?2,?3,?4)').bind(DISCOUNT_CAP_KEY,OWNER_DISCOUNT_CAP_KEY,CREDIT_REASON_KEY,REFUND_ENABLE_KEY)]);
}
beforeEach(async()=>{await cleanup();await resetFamilies();});afterEach(cleanup);
async function enable(type='invoice'){
  const s=await env.DB.prepare('SELECT updated_at FROM financial_source_types WHERE code=?1').bind(type).first<{updated_at:string}>();
  await setFinancialSourceActive(ctx(),{source_type:type,active:true,expected_updated_at:s!.updated_at});
}
async function cap(value:unknown,key=DISCOUNT_CAP_KEY){
  await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),key,JSON.stringify(value),at);
}
async function fixture(currency:'USD'|'EGP'='USD'){
  const f=(await createCard('+12125550180')).family.id,t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,?5,'2026-01-01','Africa/Cairo',?6,?6)",sub,child,f,t,currency,at);
  return {f,body:{family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05',currency,discount:{mode:'bps',value:500},lines:[{subscription_id:sub,currency,amount:1001,discount:{mode:'amount',value:100}}]}};
}
const draft=async(body:unknown)=>(await createInvoiceDraft(ctx(admin),body)).draft_id;
const confirm=(id:string,p:Principal=admin,db=env.DB)=>confirmInvoiceDraft(ctx(p,db),{draft_id:id});
const correction=(id:string)=>({draft_id:id,reason_code:'correction'});
const issues=async()=>(await reconcileLedger(ctx(),{limit:100,after:null})).issues;
const close=()=>changePeriodLock(ctx(),{period:'2026-01',action:'close',expected_version:0,expected_locked:false});
async function pay(f:string,i:string,amount:number,currency='USD'){
  return record(ctx(admin),{family_id:f,amount,currency,paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i,amount}]});
}
const noteInput=(id:string,amount:number,currency='USD')=>({invoice_id:id,amount,currency,reason_code:'correction',idempotency_key:crypto.randomUUID()});
const note=async(id:string,a:number)=>(await createCreditNote(ctx(admin),noteInput(id,a))).credit_note_id;
const balance=(family_id:string,currency='USD')=>readFamilyCredit(ctx(),{family_id,currency});
async function postedPayment(f:string,id:string,a:number){
  const p=await pay(f,id,a);await backfillLedgerSource(ctx(),{source_type:'payment',source_id:p.payment_id});return p;
}
async function confirmed(currency:'USD'|'EGP'='USD'){
  const f=await fixture(currency),d=await draft(f.body);await enable();await enable('credit_note');await enable('payment');const i=await confirm(d);return {...f,d,i:i.invoice_id};
}
describe('Phase D1 credit notes',()=>{
  it('reduces unpaid debt without creating cash or family credit and later payment can settle only residual',async()=>{
    const f=await confirmed(),id=await note(f.i,200),before=await rows('payments'),r=await confirmCreditNote(ctx(admin),id);
    expect(r).toMatchObject({credit_note_id:id,debt_reduction:200,credit_amount:0});
    expect(await balance(f.f)).toMatchObject({balance:0,lots:[]});expect(await rows('payments')).toEqual(before);
    expect((await rows('invoices')).find(i=>i.id===f.i)).toMatchObject({total:856,status:'partial'});
    await rejected(()=>pay(f.f,f.i,657));
    await postedPayment(f.f,f.i,656);
    expect((await rows('invoices')).find(i=>i.id===f.i)).toMatchObject({status:'paid'});
    expect(await issues()).toEqual([]);expect(await close()).toMatchObject({locked:true});
  });
  it('splits a partly paid invoice into debt reduction and spendable credit, preserves original facts',async()=>{
    const f=await confirmed();await postedPayment(f.f,f.i,600);
    const id=await note(f.i,400),payments=await rows('payments'),allocations=await rows('payment_allocations'),r=await confirmCreditNote(ctx(admin),id);
    expect(r).toMatchObject({credit_note_id:id,debt_reduction:256,credit_amount:144});
    expect(await balance(f.f)).toMatchObject({balance:144,lots:[{source_type:'credit_note',source_id:id,original_amount:144,balance:144}]});
    expect(await balance(f.f,'EGP')).toMatchObject({balance:0});
    expect(await rows('payments')).toEqual(payments);expect(await rows('payment_allocations')).toEqual(allocations);
    const lines=(await rows('journal_lines')).filter(l=>l.entry_id===r.journal_id);
    expect(lines).toHaveLength(3);expect(lines).toEqual(expect.arrayContaining([expect.objectContaining({account_id:'la_returns',debit:400,credit:0}),expect.objectContaining({account_id:'la_receivable',debit:0,credit:256}),expect.objectContaining({account_id:'la_family_credit',debit:0,credit:144})]));
    const stable=await snapshot();expect(await confirmCreditNote(ctx(),id)).toEqual(r);expect(await snapshot()).toEqual(stable);
    await rejected(()=>voidConfirmedInvoice(ctx(),correction(f.d)));
    await expect(run('UPDATE credit_note_history SET credit_amount=0 WHERE note_id=?1',id)).rejects.toThrow(/billing_credit_immutable/);
    await expect(run('DELETE FROM credit_ledger WHERE source_id=?1',id)).rejects.toThrow(/billing_credit_immutable/);
    expect(await issues()).toEqual([]);
  });
  it('validates explicit amount, currency, actor and configurable reasons; cancelled note never posts',async()=>{
    const f=await confirmed(),v=noteInput(f.i,100);
    for(const input of [{...v,amount:0},{...v,amount:1.5},{...v,amount:857},{...v,currency:'EGP'},{...v,reason_code:'unknown'}]){
      const before=await snapshot();await expect(createCreditNote(ctx(admin),input)).rejects.toThrow();expect(await snapshot()).toEqual(before);
    }
    await rejected(()=>createCreditNote(ctx(sales),v),'forbidden');
    const r=await createCreditNote(ctx(admin),v),stable=await snapshot();expect(await createCreditNote(ctx(admin),v)).toEqual(r);expect(await snapshot()).toEqual(stable);
    await rejected(()=>createCreditNote(ctx(admin),{...v,amount:101}));
    await cancelCreditNote(ctx(),r.credit_note_id);expect(await readCreditNote(ctx(),r.credit_note_id)).toMatchObject({status:'cancelled'});await rejected(()=>confirmCreditNote(ctx(),r.credit_note_id));
    await cap(['custom_reason'],CREDIT_REASON_KEY);await rejected(()=>createCreditNote(ctx(admin),noteInput(f.i,100)),'validation');
    const n=await createCreditNote(ctx(admin),{...noteInput(f.i,100),reason_code:'custom_reason'});
    expect(await readCreditNote(ctx(),n.credit_note_id)).toMatchObject({reason_code:'custom_reason'});
  });
  it('competing notes cannot exceed remaining creditable amount; same-note concurrent confirm replays',async()=>{
    const f=await confirmed(),a=await note(f.i,600),b=await note(f.i,300),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await confirmCreditNote(ctx(),a);settled=await snapshot();return real.batch(stmts);};
    await expect(confirmCreditNote(ctx(admin,proxy),b)).rejects.toMatchObject({code:'conflict'});expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
    const c=await note(f.i,256);let winner:Awaited<ReturnType<typeof confirmCreditNote>>|undefined;
    proxy.batch=async stmts=>{winner=await confirmCreditNote(ctx(),c);settled=await snapshot();return real.batch(stmts);};
    const r=await confirmCreditNote(ctx(admin,proxy),c);expect(winner).toBeDefined();expect(r).toEqual(winner);expect(await snapshot()).toEqual(settled);
    expect(await issues()).toEqual([]);expect(await balance(f.f)).toMatchObject({balance:0});await rejected(()=>confirmCreditNote(ctx(),b));
  });
  it('fails atomically for disabled source, closed posting day and late journal failure',async()=>{
    const f=await confirmed(),id=await note(f.i,100);
    const s=await env.DB.prepare("SELECT updated_at FROM financial_source_types WHERE code='credit_note'").first<{updated_at:string}>();
    await setFinancialSourceActive(ctx(),{source_type:'credit_note',active:false,expected_updated_at:s!.updated_at});await rejected(()=>confirmCreditNote(ctx(),id));await enable('credit_note');
    await close();await rejected(()=>confirmCreditNote(ctx(),id));await changePeriodLock(ctx(),{period:'2026-01',action:'reopen',expected_version:1,expected_locked:true});
    const before=await snapshot();
    await run("CREATE TRIGGER test_phase_d_fail BEFORE INSERT ON credit_note_history WHEN NEW.status='confirmed' BEGIN SELECT RAISE(ABORT,'test phase D rollback'); END");
    try{await expect(confirmCreditNote(ctx(),id)).rejects.toThrow(/test phase D rollback/);expect(await snapshot()).toEqual(before);}finally{await run('DROP TRIGGER test_phase_d_fail');}
    await confirmCreditNote(ctx(),id);expect(await issues()).toEqual([]);
  });
});

const reversalInput=(payment_id:string,mode='to_credit')=>({payment_id,currency:'USD',mode,reason_code:'correction',idempotency_key:crypto.randomUUID()});
const applicationInput=(origin_id:string,invoice_id:string,amount:number)=>({origin_id,invoice_id,amount,currency:'USD',idempotency_key:crypto.randomUUID()});
async function secondInvoice(f:Awaited<ReturnType<typeof confirmed>>){
  const d=await draft({...f.body,period_start:'2026-02-01',period_end:'2026-03-01',due_date:'2026-02-05'});
  return {d,i:(await confirm(d)).invoice_id};
}
async function surplus(){
  const f=await confirmed(),p=await postedPayment(f.f,f.i,856),id=await note(f.i,300);
  await confirmCreditNote(ctx(),id);const l=(await balance(f.f)).lots[0]!;
  return {...f,p,noteId:id,lot:l.id};
}
const refundInput=(p:string,allocation:string,amount:number,credit_lot_id:string)=>({payment_id:p,amount,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:allocation,amount}],idempotency_key:crypto.randomUUID(),requester_user_id:'u_admin',credit_lot_id});
describe('Phase D2 settlement and credit consumption',()=>{
  it('applies a specific credit origin to another invoice, then accepts only its residual cash payment',async()=>{
    const f=await surplus(),target=await secondInvoice(f);await enable('credit_application');
    const input=applicationInput(f.lot,target.i,200),r=await applyCredit(ctx(admin),input);
    expect(await balance(f.f)).toMatchObject({balance:100});
    expect(await readCreditOrigin(ctx(),f.lot)).toMatchObject({lot:{source_type:'credit_note',source_id:f.noteId,balance:100},entries:expect.arrayContaining([expect.objectContaining({source_type:'credit_application',source_id:r.credit_application_id,origin_id:f.lot,amount:-200})])});
    expect(await readInvoiceCredit(ctx(),target.i)).toMatchObject({outstanding:656,applications:[{id:r.credit_application_id,origin_id:f.lot,amount:200}]});
    const stable=await snapshot();expect(await applyCredit(ctx(admin),input)).toEqual(r);expect(await snapshot()).toEqual(stable);
    await rejected(()=>applyCredit(ctx(admin),{...input,amount:201}));
    await rejected(()=>applyCredit(ctx(),applicationInput(f.lot,target.i,101)));
    await rejected(()=>applyCredit(ctx(),{...applicationInput(f.lot,target.i,1),currency:'EGP'}));
    await rejected(()=>pay(f.f,target.i,657));await postedPayment(f.f,target.i,656);
    expect(await readInvoiceCredit(ctx(),target.i)).toMatchObject({outstanding:0});
    await rejected(()=>voidConfirmedInvoice(ctx(),correction(target.d)));expect(await issues()).toEqual([]);
  });
  it('unallocates a multi-invoice payment to reusable credit without changing original receipts',async()=>{
    const f=await confirmed(),target=await secondInvoice(f);await enable('payment_reversal');await enable('journal_reversal');await enable('credit_application');
    const p=await record(ctx(admin),{family_id:f.f,amount:1000,currency:'USD',paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:f.i,amount:600},{invoice_id:target.i,amount:400}]});
    await backfillLedgerSource(ctx(),{source_type:'payment',source_id:p.payment_id});
    const payments=await rows('payments'),allocations=await rows('payment_allocations'),v=reversalInput(p.payment_id),r=await reversePayment(ctx(admin),v);
    expect(r.credit_lot_id).toBeTruthy();expect(await rows('payments')).toEqual(payments);expect(await rows('payment_allocations')).toEqual(allocations);
    expect(await readPaymentReversal(ctx(),r.payment_reversal_id)).toMatchObject({payment_id:p.payment_id,mode:'to_credit',amount:1000,allocations:expect.arrayContaining([expect.objectContaining({amount:600}),expect.objectContaining({amount:400})])});
    expect(await readInvoiceCredit(ctx(),f.i)).toMatchObject({outstanding:856});expect(await readInvoiceCredit(ctx(),target.i)).toMatchObject({outstanding:856});
    expect(await readConfirmedInvoicePayments(ctx(),f.i)).toMatchObject({invoice:{status:'open'},payments:[{payment_id:p.payment_id,allocated_amount:600,effective_allocated_amount:0,reversal_id:r.payment_reversal_id,reversal_mode:'to_credit'}]});
    expect(await balance(f.f)).toMatchObject({balance:1000});
    const before=await snapshot();expect(await reversePayment(ctx(admin),v)).toEqual(r);expect(await snapshot()).toEqual(before);
    await rejected(()=>reversePayment(ctx(admin),{...v,mode:'cash_correction'}));
    const returned=await returnInvoiceToDraft(ctx(),correction(f.d));expect(returned.draft_id).toBeTruthy();
    const replacement=await confirm(returned.draft_id!);
    await applyCredit(ctx(admin),applicationInput(r.credit_lot_id!,replacement.invoice_id,856));
    expect(await balance(f.f)).toMatchObject({balance:144});expect(await readInvoiceCredit(ctx(),replacement.invoice_id)).toMatchObject({outstanding:0});
    expect(await issues()).toEqual([]);expect(await close()).toMatchObject({locked:true});
  });
  it('cash recording correction creates no spendable credit, permits unpaid void, and respects original lock',async()=>{
    const f=await confirmed(),p=await postedPayment(f.f,f.i,856);await enable('payment_reversal');await enable('journal_reversal');
    const v=reversalInput(p.payment_id,'cash_correction');await close();
    await rejected(()=>reversePayment(ctx(admin),v));await changePeriodLock(ctx(),{period:'2026-01',action:'reopen',expected_version:1,expected_locked:true});
    const r=await reversePayment(ctx(admin),v);
    expect(r.credit_lot_id).toBeNull();expect(await balance(f.f)).toMatchObject({balance:0});
    const lines=(await rows('journal_lines')).filter(l=>l.entry_id===r.journal_id);
    expect(lines).toEqual(expect.arrayContaining([expect.objectContaining({account_id:'la_receivable',debit:856,credit:0}),expect.objectContaining({account_id:'la_cash',debit:0,credit:856})]));
    await voidConfirmedInvoice(ctx(),correction(f.d));expect(await issues()).toEqual([]);
  });
  it('two credit applications racing for the same origin cannot consume it twice',async()=>{
    const f=await surplus(),target=await secondInvoice(f);await enable('credit_application');
    const v=applicationInput(f.lot,target.i,200),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await applyCredit(ctx(admin),applicationInput(f.lot,target.i,200));settled=await snapshot();return real.batch(stmts);};
    await expect(applyCredit(ctx(admin,proxy),v)).rejects.toMatchObject({code:'conflict'});
    expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);expect(await balance(f.f)).toMatchObject({balance:100});
  });
  it('linked two-person refund consumes the same origin as applications, never recognizes returns twice',async()=>{
    const f=await surplus(),target=await secondInvoice(f);await enable('refund');await enable('credit_application');await cap(true,REFUND_ENABLE_KEY);
    const a=(await rows('payment_allocations')).find(x=>x.payment_id===f.p.payment_id)!;
    const v=refundInput(f.p.payment_id,String(a.id),200,f.lot),{credit_lot_id:_,...unlinked}=v;
    await rejected(()=>createRefundApproval(ctx(),unlinked));
    const approved=await createRefundApproval(ctx(owner),v);
    await applyCredit(ctx(admin),applicationInput(f.lot,target.i,150));
    await rejected(()=>recordRefund(ctx(admin),{approval_id:approved.approval_id,idempotency_key:v.idempotency_key}));
    const valid=refundInput(f.p.payment_id,String(a.id),150,f.lot),approval=await createRefundApproval(ctx(owner),valid),execute={approval_id:approval.approval_id,idempotency_key:valid.idempotency_key};
    await rejected(()=>recordRefund(ctx(owner),execute));
    const r=await recordRefund(ctx(admin),execute);expect(await balance(f.f)).toMatchObject({balance:0});
    const j=(await rows('journal_entries')).find(x=>x.source_type==='refund'&&x.source_id===r.refund_id)!;
    const lines=(await rows('journal_lines')).filter(l=>l.entry_id===j.id);
    expect(lines).toHaveLength(2);expect(lines).toEqual(expect.arrayContaining([expect.objectContaining({account_id:'la_family_credit',debit:150,credit:0}),expect.objectContaining({account_id:'la_cash',debit:0,credit:150})]));
    expect(await readCreditOrigin(ctx(),f.lot)).toMatchObject({entries:expect.arrayContaining([expect.objectContaining({source_type:'refund',source_id:r.refund_id,amount:-150})])});
    const stable=await snapshot();expect(await recordRefund(ctx(admin),execute)).toEqual(r);expect(await snapshot()).toEqual(stable);
    await rejected(()=>applyCredit(ctx(),applicationInput(f.lot,target.i,1)));
    await enable('payment_reversal');await rejected(()=>reversePayment(ctx(),reversalInput(f.p.payment_id)));
    expect(await issues()).toEqual([]);expect(await close()).toMatchObject({locked:true});
  });
  it('payment reversal rolls back every allocation and credit row on late failure, then exact concurrent replay succeeds',async()=>{
    const f=await confirmed(),p=await postedPayment(f.f,f.i,600);await enable('payment_reversal');
    const v=reversalInput(p.payment_id),before=await snapshot();
    await run("CREATE TRIGGER test_phase_d_reversal_fail BEFORE INSERT ON payment_reversal_receipts BEGIN SELECT RAISE(ABORT,'test reversal rollback'); END");
    try{await expect(reversePayment(ctx(admin),v)).rejects.toThrow(/test reversal rollback/);expect(await snapshot()).toEqual(before);}finally{await run('DROP TRIGGER test_phase_d_reversal_fail');}
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let winner:Awaited<ReturnType<typeof reversePayment>>|undefined,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{winner=await reversePayment(ctx(admin),v);settled=await snapshot();return real.batch(stmts);};
    expect(await reversePayment(ctx(admin,proxy),v)).toEqual(winner);expect(winner).toBeDefined();expect(await snapshot()).toEqual(settled);
    expect(await balance(f.f)).toMatchObject({balance:600});expect(await issues()).toEqual([]);
  });
});

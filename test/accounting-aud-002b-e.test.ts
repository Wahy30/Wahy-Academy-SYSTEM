// AUD-002b-e: mutate only the staged posting day before the real atomic D1 batch. Fictional data only.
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
import { createCreditNote,confirmCreditNote,readFamilyCredit } from '../src/modules/billing/credit-notes';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { applyCredit } from '../src/modules/billing/credit-applications';
import { createRefundApproval,recordRefund,REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { createExpense } from '../src/modules/billing/expenses';
import { confirmExpense,voidExpense } from '../src/modules/billing/expense-ledger';
import { createPayroll } from '../src/modules/billing/payroll';
import { confirmPayroll,voidPayroll } from '../src/modules/billing/payroll-ledger';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { cairoToday } from '../src/shared/time';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-01-15T12:00:00.000Z',now=new Date(at),day='2026-01-14';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
function context(p:Principal=admin,clock=now,db=env.DB):{ctx:Ctx;tx:TxImpl}{
  const tx=new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock});
  return {ctx:{db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx},tx};
}
const ctx=(p:Principal=admin,clock=now)=>context(p,clock).ctx;
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const key=()=>crypto.randomUUID();
const tables=['journal_entries','journal_lines','credit_note_history','credit_ledger','credit_applications','payment_reversals','payment_allocation_reversals','payment_reversal_receipts','refunds','refund_approvals','expense_history','payroll_history','invoices','audit_log','events'];
const snapshot=()=>Promise.all(tables.map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
async function enable(source_type:string){
  const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');
  if(!s.active)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});
}
let phone=190;
async function fixture(){
  const f=(await createCard('+1202555'+String(++phone).padStart(4,'0'))).family.id,t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Cairo teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Cairo child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,at);
  return {f,t,sub};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
async function invoice(f:Fixture,start='2026-01-01',end='2026-02-01'){
  const discount={mode:'amount',value:0},d=await createInvoiceDraft(ctx(),{family_id:f.f,period_start:start,period_end:end,due_date:start,currency:'USD',discount,lines:[{subscription_id:f.sub,currency:'USD',amount:1000,discount}]});
  return (await confirmInvoiceDraft(ctx(),{draft_id:d.draft_id})).invoice_id;
}
async function paid(f:Fixture,i:string){
  const p=await record(ctx(owner),{family_id:f.f,amount:1000,currency:'USD',paid_at:at,idempotency_key:key(),allocations:[{invoice_id:i,amount:1000}]});
  await backfillLedgerSource(ctx(),{source_type:'payment',source_id:p.payment_id});return p.payment_id;
}
type Edge={instant:string;correct:string;wrong:string};
async function check(edge:Edge,operation:(c:Ctx)=>Promise<unknown>,history?:'expense_history'|'payroll_history'){
  const clock=new Date(edge.instant),before=await snapshot(),db=env.DB,proxy=Object.create(db) as D1Database;
  proxy.prepare=db.prepare.bind(db);let raw:unknown;proxy.batch=async stmts=>{try{return await db.batch(stmts);}catch(e){raw=e;throw e;}};
  const bad=context(admin,clock,proxy),write=bad.tx.run.bind(bad.tx);let altered=0;
  bad.tx.run=(sql,params,audit)=>{
    if(sql.startsWith('INSERT INTO journal_entries(')||(history&&sql.startsWith('INSERT INTO '+history+'('))){
      const p=params.map(v=>{if(v===edge.correct){altered++;return edge.wrong;}return v;});return write(sql,p,audit);
    }
    return write(sql,params,audit);
  };
  await expect(operation(bad.ctx)).rejects.toMatchObject({code:'conflict'});
  expect(altered).toBe(history?2:1);expect(String(raw)).toMatch(/billing_(credit|refund|expense|payroll)_conflict/);expect(await snapshot()).toEqual(before);
  const good=context(admin,clock),writeGood=good.tx.run.bind(good.tx);let journal='';
  good.tx.run=(sql,params,audit)=>{if(sql.startsWith('INSERT INTO journal_entries('))journal=String(params[0]);return writeGood(sql,params,audit);};
  await operation(good.ctx);expect(journal).not.toBe('');
  expect(await stmt('SELECT posting_date,status FROM journal_entries WHERE id=?1',journal).first()).toEqual({posting_date:edge.correct,status:'posted'});
}
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it('AUD-002b-e rejects the other offset on every correction and void, and accepts the exact Cairo day',async()=>{
  await resetFamilies();await seedUsdEgpRate(env.DB);
  for(const s of ['invoice','payment','credit_note','payment_reversal','credit_application','refund','expense','payroll_accrual','journal_reversal'])await enable(s);
  await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),REFUND_ENABLE_KEY,'true',at);
  const edges:Edge[]=[{instant:'2026-01-31T21:30:00.000Z',correct:'2026-01-31',wrong:'2026-02-01'},{instant:'2026-04-24T21:30:00.000Z',correct:'2026-04-25',wrong:'2026-04-24'}];
  for(const edge of edges){
    expect(cairoToday(new Date(edge.instant))).toBe(edge.correct);
    const f=await fixture(),i=await invoice(f),p=await paid(f,i),note=await createCreditNote(ctx(owner),{invoice_id:i,amount:300,currency:'USD',reason_code:'correction',idempotency_key:key()});
    await check(edge,c=>confirmCreditNote(c,note.credit_note_id));
    const lot=(await readFamilyCredit(ctx(owner),{family_id:f.f,currency:'USD'})).lots[0]!;
    const target=await invoice(f,'2026-02-01','2026-03-01'),application={origin_id:lot.id,invoice_id:target,amount:100,currency:'USD',idempotency_key:key()};
    await check(edge,c=>applyCredit(c,application));
    const a=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',p).first<{id:string}>();if(!a)throw Error('missing allocation');
    const refundKey=key(),approval=await createRefundApproval(ctx(owner,new Date(edge.instant)),{payment_id:p,amount:100,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:a.id,amount:100}],idempotency_key:refundKey,requester_user_id:'u_admin',credit_lot_id:lot.id});
    await check(edge,c=>recordRefund(c,{approval_id:approval.approval_id,idempotency_key:refundKey}));
    const g=await fixture(),j=await invoice(g),payment=await paid(g,j),reversal={payment_id:payment,currency:'USD',mode:'to_credit',reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:key()};
    await check(edge,c=>reversePayment(c,reversal));
    const e=await createExpense(ctx(),{expense:{category_code:'software',currency:'USD',amount:1000,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:null},idempotency_key:key()});
    await confirmExpense(ctx(owner),{expense_id:e.expense_id,expected_version:1,deferral_reason:null});
    await check(edge,c=>voidExpense(c,{expense_id:e.expense_id,expected_version:2,reason_code:'correction'}),'expense_history');
    const h=await createPayroll(ctx(owner),{payroll:{teacher_id:f.t,category_code:'teacher_pay',currency:'USD',amount:1000,period_start:'2026-01-01',period_end:day},idempotency_key:key()});
    await confirmPayroll(ctx(),{payroll_id:h.payroll_id,expected_version:1,deferral_reason:null,approval_reason:'مراجعة المرتب'});
    await check(edge,c=>voidPayroll(c,{payroll_id:h.payroll_id,expected_version:2,reason_code:'correction'}),'payroll_history');
  }
},120000);

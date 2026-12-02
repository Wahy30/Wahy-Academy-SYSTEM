// Cash refund of the family credit left by a reversed payment (voided paid invoice). Fictional data only.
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

it('credit left by a reversed payment can be refunded in cash: debit family credit, credit cash, balance drops, over-refund and same-user are rejected',async()=>{
  await resetFamilies();
  for(const s of ['invoice','payment','payment_reversal','refund','journal_reversal'])await enable(s);
  await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),REFUND_ENABLE_KEY,'true',at);
  const f=await fixture(),i=await invoice(f),p=await paid(f,i);
  await reversePayment(ctx(),{payment_id:p,currency:'USD',mode:'to_credit',reason_code:'other',reversal_reason:'إلغاء الفاتورة: تجربة',idempotency_key:key()});
  const lot=(await readFamilyCredit(ctx(owner),{family_id:f.f,currency:'USD'})).lots[0]!;expect(lot.balance).toBe(1000);
  const a=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',p).first<{id:string}>();if(!a)throw Error('missing allocation');
  const ask=(amount:number,k:string)=>createRefundApproval(ctx(owner),{payment_id:p,amount,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:a.id,amount}],idempotency_key:k,requester_user_id:'u_admin',credit_lot_id:lot.id});
  await expect(ask(1001,key())).rejects.toMatchObject({code:'conflict'}); // more than the credit balance
  const k=key(),approval=await ask(400,k);
  await expect(recordRefund(ctx(owner),{approval_id:approval.approval_id,idempotency_key:k})).rejects.toBeTruthy(); // the approver cannot also record it
  const before=(await stmt('SELECT COUNT(*) n FROM journal_entries').first<{n:number}>())!.n;
  const r=await recordRefund(ctx(admin),{approval_id:approval.approval_id,idempotency_key:k});
  expect((await readFamilyCredit(ctx(owner),{family_id:f.f,currency:'USD'})).lots[0]!.balance).toBe(600);
  const j=await stmt("SELECT e.id FROM journal_entries e WHERE e.source_type='refund' AND e.source_id=?1 AND e.status='posted'",r.refund_id).first<{id:string}>();expect(j).toBeTruthy();
  const lines=(await stmt("SELECT a.account_type t,l.debit d,l.credit c FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=?1 ORDER BY l.debit DESC",j!.id).all<{t:string;d:number;c:number}>()).results;
  expect(lines).toEqual([{t:'liability',d:400,c:0},{t:'asset',d:0,c:400}]);
  expect((await stmt("SELECT COUNT(*) n FROM audit_log WHERE entity='refunds' AND entity_id=?1",r.refund_id).first<{n:number}>())!.n).toBeGreaterThan(0);
  expect((await stmt('SELECT COUNT(*) n FROM journal_entries').first<{n:number}>())!.n).toBe(before+1);
},120000);

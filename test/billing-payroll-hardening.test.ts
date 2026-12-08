// Phase F guard hardening: independent fictional data only. Unconfirmed; money logic reviewed by ChatGPT only.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { ulid } from '../src/shared/ulid';
import { createPayroll,revisePayroll,cancelPayroll,readPayrollDraft } from '../src/modules/billing/payroll';
import { confirmPayroll,recordPayrollPayment,voidPayroll,readPayroll,readPayrollByPeriod } from '../src/modules/billing/payroll-ledger';
import { reverseJournal } from '../src/modules/billing/ledger-posting';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { reconcileLedger } from '../src/modules/billing/ledger-reconciliation';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { resetFamilies } from './support/families-harness';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
const at='2026-01-15T12:00:00.000Z',now=new Date(at),day='2026-01-14';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};}
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const tables=['payroll_payments','payroll_history','payroll_documents'];
const snapshot=()=>Promise.all([...tables,'audit_log','journal_entries','journal_lines','period_lock_actions','teachers'].map(rows));
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
async function cleanup(){
  const db=env.DB,names=[...tables.map(t=>'billing_'+t+'_no_delete'),'ledger_journal_lines_no_delete','ledger_journal_entries_no_delete','ledger_period_actions_no_delete','ledger_period_locks_no_delete'],defs=await Promise.all(names.map(n=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(defs.some(d=>!d?.sql))throw Error('missing payroll cleanup guard');
  await db.batch([...names.map(n=>db.prepare('DROP TRIGGER '+n)),...tables.map(t=>db.prepare('DELETE FROM '+t)),db.prepare("DELETE FROM journal_lines WHERE entry_id IN (SELECT id FROM journal_entries WHERE source_type IN ('payroll_accrual','payroll_payment') OR (source_type='journal_reversal' AND reversal_of IN (SELECT id FROM journal_entries WHERE source_type='payroll_accrual')))"),db.prepare("DELETE FROM journal_entries WHERE source_type IN ('payroll_accrual','payroll_payment') OR (source_type='journal_reversal' AND reversal_of IN (SELECT id FROM journal_entries WHERE source_type='payroll_accrual'))"),db.prepare('DELETE FROM period_lock_actions'),db.prepare('DELETE FROM period_locks'),db.prepare("UPDATE financial_source_types SET active=0,updated_at='2026-01-01T00:00:00.000Z' WHERE code IN ('payroll_accrual','payroll_payment','journal_reversal')"),...defs.map(d=>db.prepare(d!.sql))]);
}
let teacherId:string;
async function teacher(active=1){
  const id=ulid();await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,active,created_at,updated_at) VALUES(?1,'Fictional teacher','male',600,?2,?3,?3)",id,active,at);return id;
}
// نفس سبب billing-ledger-legacy: cleanup تقيل + resetFamilies، ومهلة الهوك الافتراضية 10s
// عدّاها في CI (10249ms) فبقى STACK_TRACE_ERROR. ميزانية صريحة للهوك ده بس.
beforeEach(async()=>{await cleanup();await resetFamilies();teacherId=await teacher();},30000);afterEach(cleanup);
const facts=(category_code='teacher_pay',currency='USD',amount=1000,teacher_id=teacherId)=>({category_code,currency,amount,period_start:'2026-01-01',period_end:day,teacher_id});
const input=(payroll=facts())=>({payroll,idempotency_key:crypto.randomUUID()});
const draft=async(payroll=facts())=>(await createPayroll(ctx(),input(payroll))).payroll_id;
async function rejectedMessage(f:()=>Promise<unknown>,message:string,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code,message});expect(await snapshot()).toEqual(before);}
async function enable(source_type='payroll_accrual'){
  const s=await env.DB.prepare('SELECT updated_at FROM financial_source_types WHERE code=?1').bind(source_type).first<{updated_at:string}>();
  await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s!.updated_at});
}
const confirmInput=(payroll_id:string,expected_version=1,deferral_reason:string|null=null)=>({payroll_id,expected_version,deferral_reason});
const confirm=(id:string)=>confirmPayroll(ctx(owner),confirmInput(id));
const payInput=(payroll_id:string,amount:number,currency='USD',payment_date=day)=>({payroll_id,amount,currency,payment_date,idempotency_key:crypto.randomUUID()});
const voidInput=(payroll_id:string,expected_version=2)=>({payroll_id,expected_version,reason_code:'correction'});
const issues=async()=>{await recomputeAll(env.DB);return (await reconcileLedger(ctx(owner),{limit:100,after:null})).issues;};
const close=(period:string,clock=now)=>changePeriodLock(ctx(owner,env.DB,clock),{period,action:'close',expected_version:0,expected_locked:false});
const report=(period_start='2026-01-01',period_end='2026-01-31',currency='USD',category_code:string|null=null)=>readPayrollByPeriod(ctx(),{period_start,period_end,currency,category_code});

async function corrupt(name:string,sql:string,...args:unknown[]){
  const db=env.DB,guard=await db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{sql:string}>();
  if(!guard?.sql)throw Error('missing fixture guard');
  await db.batch([db.prepare('DROP TRIGGER '+name),db.prepare(sql).bind(...args),db.prepare(guard.sql)]);
}
describe('Phase F guard hardening — fictional fixtures',()=>{
  it('translates concurrent draft revision conflicts, exact create retry, and changed create replay',async()=>{
    const id=await draft(),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await revisePayroll(ctx(),{payroll_id:id,expected_version:1,payroll:facts('teacher_pay','USD',1200)});stable=await snapshot();return real.batch(stmts);};
    await expect(revisePayroll(ctx(admin,proxy),{payroll_id:id,expected_version:1,payroll:facts('teacher_pay','USD',1300)})).rejects.toMatchObject({code:'conflict',message:'payroll changed; retry exact request'});
    expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);expect(await readPayrollDraft(ctx(),id)).toMatchObject({amount:1200,version:2});
    const v=input();let winner:Awaited<ReturnType<typeof createPayroll>>|undefined;
    proxy.batch=async stmts=>{winner=await createPayroll(ctx(),v);stable=await snapshot();return real.batch(stmts);};
    const result=await createPayroll(ctx(admin,proxy),v);expect(winner).toBeDefined();expect(result).toEqual(winner);expect(await snapshot()).toEqual(stable);
    const other=input();proxy.batch=async stmts=>{await createPayroll(ctx(),other);stable=await snapshot();return real.batch(stmts);};
    await expect(createPayroll(ctx(admin,proxy),{...other,payroll:{...other.payroll,amount:2000}})).rejects.toMatchObject({code:'conflict',message:'payroll replay differs'});
    expect(await snapshot()).toEqual(stable);
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('rejects unknown teachers and deletion between confirmation validation and commit',async()=>{
    await rejectedMessage(()=>createPayroll(ctx(),input(facts('teacher_pay','USD',1000,ulid()))),'payroll teacher unavailable');
    const id=await draft(),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);await enable();
    let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await run('UPDATE teachers SET deleted_at=?2 WHERE id=?1',teacherId,at);stable=await snapshot();return real.batch(stmts);};
    await expect(confirmPayroll(ctx(owner,proxy),confirmInput(id))).rejects.toMatchObject({code:'conflict'});expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);
    await rejectedMessage(()=>confirm(id),'payroll teacher unavailable');expect(await readPayrollDraft(ctx(),id)).toMatchObject({status:'draft'});
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('blocks duplicate and partially overlapping service periods, including across currencies, but accepts adjacent periods',async()=>{
    const id=await draft({...facts(),period_end:'2026-01-07'});await enable();await confirm(id);
    const duplicate=await draft({...facts(),period_end:'2026-01-07'}),partial=await draft({...facts('teacher_pay','EGP'),period_start:'2026-01-07'}),adjacent=await draft({...facts(),period_start:'2026-01-08'});
    await rejectedMessage(()=>confirm(duplicate),'payroll period overlaps confirmed document');await rejectedMessage(()=>confirm(partial),'payroll period overlaps confirmed document');
    await confirm(adjacent);expect(await readPayroll(ctx(),adjacent)).toMatchObject({payroll:{status:'confirmed',period_start:'2026-01-08'}});expect(await issues()).toEqual([]);
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('confirm and cancel reject stale versions and confirmation rechecks the future date',async()=>{
    const id=await draft();await enable();
    await rejectedMessage(()=>voidPayroll(ctx(),voidInput(id,1)),'confirmed payroll unavailable for void');
    await revisePayroll(ctx(),{payroll_id:id,expected_version:1,payroll:facts('teacher_pay','USD',1100)});
    await rejectedMessage(()=>confirmPayroll(ctx(owner),confirmInput(id)),'payroll draft changed');
    await rejectedMessage(()=>cancelPayroll(ctx(),{payroll_id:id,expected_version:1,reason_code:'correction'}),'payroll draft changed');
    const earlier=new Date('2026-01-13T12:00:00.000Z');
    await rejectedMessage(()=>confirmPayroll(ctx(owner,env.DB,earlier),confirmInput(id,2)),'payroll date is in the future');
    await confirmPayroll(ctx(owner),confirmInput(id,2));await enable('journal_reversal');
    await rejectedMessage(()=>voidPayroll(ctx(),voidInput(id,2)),'confirmed payroll unavailable for void');
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('an unsealed existing reversal blocks confirmation replay, payment and void; it is not silently adopted',async()=>{
    const id=await draft();await enable();await enable('payroll_payment');await enable('journal_reversal');const r=await confirm(id);
    await reverseJournal(ctx(),{journal_id:r.journal_id,posting_date:day});
    // صف البند بقى شايل حقول عرض (document_ref/document_day/journal_posting_date) — مقارنة بالهوية.
    expect(await issues()).toContainEqual(expect.objectContaining({source_type:'payroll_accrual',source_id:id,issue:'amount_mismatch'}));
    await rejectedMessage(()=>confirm(id),'payroll does not reconcile');
    await rejectedMessage(()=>recordPayrollPayment(ctx(),payInput(id,1)),'payroll does not reconcile');
    await rejectedMessage(()=>voidPayroll(ctx(),voidInput(id)),'payroll does not reconcile');
    await rejected(()=>close('2026-01'));
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('invalid payment receipt fails exact replay, and invalid original posting facts block settlement',async()=>{
    const id=await draft();await enable();await enable('payroll_payment');await confirm(id);const p=payInput(id,100),r=await recordPayrollPayment(ctx(),p);
    await corrupt('billing_payroll_payments_no_update','UPDATE payroll_payments SET payment_date=?2 WHERE id=?1',r.payroll_payment_id,'2026-01-15');
    expect(await issues()).toContainEqual(expect.objectContaining({source_type:'payroll_payment',source_id:r.payroll_payment_id,issue:'amount_mismatch'}));
    await rejectedMessage(()=>recordPayrollPayment(ctx(),{...p,payment_date:'2026-01-15'}),'payroll payment does not reconcile');
    await corrupt('billing_payroll_history_no_update',"UPDATE payroll_history SET posting_date=?2 WHERE payroll_id=?1 AND status='confirmed'",id,'2026-01-13');
    await rejectedMessage(()=>recordPayrollPayment(ctx(),payInput(id,1)),'payroll does not reconcile');
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('void rejects a damaged original journal shape before creating a reversal',async()=>{
    const id=await draft();await enable();await enable('journal_reversal');const r=await confirm(id);
    const l=(await rows('journal_lines')).find(x=>x.entry_id===r.journal_id)!;
    await corrupt('ledger_journal_lines_no_delete','DELETE FROM journal_lines WHERE id=?1',l.id);
    await rejectedMessage(()=>voidPayroll(ctx(),voidInput(id)),'payroll journal shape unavailable');
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('payment snapshot assertion rejects a concurrent payment even when both would fit',async()=>{
    const id=await draft();await enable();await enable('payroll_payment');await confirm(id);
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await recordPayrollPayment(ctx(),payInput(id,200));stable=await snapshot();return real.batch(stmts);};
    await expect(recordPayrollPayment(ctx(admin,proxy),payInput(id,300))).rejects.toMatchObject({code:'conflict',message:'payroll payment changed'});
    expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);expect(await readPayroll(ctx(),id)).toMatchObject({paid_amount:200,outstanding:800});
    await recordPayrollPayment(ctx(),payInput(id,300));expect(await readPayroll(ctx(),id)).toMatchObject({paid_amount:500,outstanding:500});
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('rejects invalid balances and unsafe summed settlements even when individual stored amounts are safe',async()=>{
    const id=await draft();await enable();await enable('payroll_payment');await confirm(id);
    const p=await recordPayrollPayment(ctx(),payInput(id,400));await recordPayrollPayment(ctx(),payInput(id,600));
    await corrupt('billing_payroll_payments_no_update','UPDATE payroll_payments SET amount=?2 WHERE id=?1',p.payroll_payment_id,1001);
    await rejectedMessage(()=>readPayroll(ctx(),id),'payroll balance invalid');
    await rejectedMessage(()=>recordPayrollPayment(ctx(),payInput(id,1)),"الدفعة أكبر من المتبقي على المرتب ده. راجع المتبقي قبل الدفع.");
    await corrupt('billing_payroll_payments_no_update','UPDATE payroll_payments SET amount=?2 WHERE id=?1',p.payroll_payment_id,Number.MAX_SAFE_INTEGER);
    await rejectedMessage(()=>readPayroll(ctx(),id),'invalid payroll payment total');
    await corrupt('billing_payroll_payments_no_update','UPDATE payroll_payments SET amount=?2 WHERE id=?1',p.payroll_payment_id,400);
    await corrupt('billing_payroll_history_no_update',"UPDATE payroll_history SET status='cancelled',journal_id=NULL,category_version_id=NULL,posting_date=NULL WHERE payroll_id=?1 AND status='confirmed'",id);
    await rejectedMessage(()=>readPayroll(ctx(),id),'payroll balance invalid');
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('rejects unknown payrolls, reversed report periods and unsafe aggregate recognition totals',async()=>{
    const missing=ulid();await rejectedMessage(()=>readPayrollDraft(ctx(),missing),'payroll unavailable');await rejectedMessage(()=>readPayroll(ctx(),missing),'payroll unavailable');
    await rejectedMessage(()=>report('2026-01-31','2026-01-01'),'invalid payroll report period','validation');
    await enable();await confirm(await draft(facts('teacher_pay','USD',Number.MAX_SAFE_INTEGER)));await confirm(await draft(facts('teacher_pay','USD',1,await teacher())));
    await rejectedMessage(()=>report(),'payroll period total exceeds safe integer');
  });
  it('enforces the history size boundary of 500 versions without silent truncation',async()=>{
    const id=await draft(),db=env.DB;
    for(let start=2;start<=501;start+=50){
      const stmts:D1PreparedStatement[]=[];
      for(let version=start;version<=Math.min(start+49,501);version++)stmts.push(db.prepare("INSERT INTO payroll_history(id,payroll_id,version,status,category_code,currency,amount,period_start,period_end,teacher_id,created_at,created_by) VALUES(?1,?2,?3,'draft','teacher_pay','USD',1000,'2026-01-01',?4,?5,?6,'user:u_admin')").bind(ulid(),id,version,day,teacherId,at));
      await db.batch(stmts);
    }
    expect(await readPayrollDraft(ctx(),id)).toMatchObject({version:501});await expect(readPayroll(ctx(),id)).rejects.toMatchObject({code:'conflict',message:'payroll drill-down requires reviewed export'});
  },15000);
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('bounds real payment drill-down and posting-date report separately at 500 movements',async()=>{
    const id=await draft(),db=env.DB;await enable();await enable('payroll_payment');await confirm(id);
    // Valid fictional historical settlement rows: exact two-line posted journal per one-minor-unit payment.
    for(let start=0;start<501;start+=10){
      const stmts:D1PreparedStatement[]=[];
      for(let i=start;i<Math.min(start+10,501);i++){
        const p=ulid(),j=ulid(),key=crypto.randomUUID().replace(/-/g,'').repeat(2);
        stmts.push(db.prepare("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,'payroll_payment',?2,'pay',?3,'USD','draft',?4,'user:u_admin',?4)").bind(j,p,day,at));
        for(const [account,debit,credit] of [['la_salary_payable',1,0],['la_cash',0,1]] as const)stmts.push(db.prepare("INSERT INTO journal_lines(id,entry_id,currency,account_id,debit,credit,created_at,created_by) VALUES(?1,?2,'USD',?3,?4,?5,?6,'user:u_admin')").bind(ulid(),j,account,debit,credit,at));
        stmts.push(db.prepare("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1").bind(j,at));
        stmts.push(db.prepare("INSERT INTO payroll_payments(id,payroll_id,currency,amount,payment_date,journal_id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,'USD',1,?3,?4,?5,?6,'user:u_admin')").bind(p,id,day,j,key,at));
      }
      await db.batch(stmts);
      if(start===490){expect(await readPayroll(ctx(),id)).toMatchObject({paid_amount:500,outstanding:500});await expect(report()).rejects.toMatchObject({code:'conflict',message:'payroll period requires a narrower selection'});}
    }
    await expect(readPayroll(ctx(),id)).rejects.toMatchObject({code:'conflict',message:'payroll drill-down requires reviewed export'});
    expect(await report('2026-01-01','2026-01-13')).toMatchObject({recognized_amount:0,paid_amount:0});
  },30000);
});

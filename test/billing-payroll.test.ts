// Phase F fictional data only. Unconfirmed; money logic reviewed by ChatGPT only.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { ulid } from '../src/shared/ulid';
import { createPayroll,revisePayroll,cancelPayroll,readPayrollDraft,payrollPaymentInput } from '../src/modules/billing/payroll';
import { confirmPayroll,recordPayrollPayment,voidPayroll,readPayroll,readPayrollByPeriod } from '../src/modules/billing/payroll-ledger';
import { postJournal,reverseJournal } from '../src/modules/billing/ledger-posting';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { reconcileLedger } from '../src/modules/billing/ledger-reconciliation';
import { createFinancialCategory,reviseFinancialCategory,setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { resetFamilies } from './support/families-harness';
import { seedUsdEgpRate } from './support/fx';
import { approveWithinLimit,requestApproval } from '../src/modules/billing/finance-approvals';
const at='2026-01-15T12:00:00.000Z',now=new Date(at),day='2026-01-14';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};}
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const tables=['payroll_payments','payroll_history','payroll_documents'];
const snapshot=()=>Promise.all([...tables,'audit_log','journal_entries','journal_lines','period_lock_actions'].map(rows));
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
async function cleanup(){
  const db=env.DB,names=[...tables.map(t=>'billing_'+t+'_no_delete'),'ledger_financial_category_history_no_delete','ledger_financial_categories_no_delete','ledger_journal_lines_no_delete','ledger_journal_entries_no_delete','ledger_period_actions_no_delete','ledger_period_locks_no_delete'],defs=await Promise.all(names.map(n=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(defs.some(d=>!d?.sql))throw Error('missing payroll cleanup guard');
  await db.batch([...names.map(n=>db.prepare('DROP TRIGGER '+n)),...tables.map(t=>db.prepare('DELETE FROM '+t)),db.prepare("DELETE FROM journal_lines WHERE entry_id IN (SELECT id FROM journal_entries WHERE source_type IN ('payroll_accrual','payroll_payment') OR (source_type='journal_reversal' AND reversal_of IN (SELECT id FROM journal_entries WHERE source_type='payroll_accrual')))"),db.prepare("DELETE FROM journal_entries WHERE source_type IN ('payroll_accrual','payroll_payment') OR (source_type='journal_reversal' AND reversal_of IN (SELECT id FROM journal_entries WHERE source_type='payroll_accrual'))"),db.prepare('DELETE FROM period_lock_actions'),db.prepare('DELETE FROM period_locks'),db.prepare("UPDATE financial_source_types SET active=0,updated_at='2026-01-01T00:00:00.000Z' WHERE code IN ('payroll_accrual','payroll_payment','journal_reversal')"),db.prepare("DELETE FROM financial_category_history WHERE category_id IN (SELECT id FROM financial_categories WHERE code GLOB 'fake_payroll_*')"),db.prepare("DELETE FROM financial_categories WHERE code GLOB 'fake_payroll_*'"),...defs.map(d=>db.prepare(d!.sql))]);
}
let teacherId:string;
async function teacher(active=1){
  const id=ulid();await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,active,created_at,updated_at) VALUES(?1,'Fictional teacher','male',600,?2,?3,?3)",id,active,at);return id;
}
beforeEach(async()=>{await cleanup();await resetFamilies();await seedUsdEgpRate(env.DB);teacherId=await teacher();});afterEach(cleanup);
const facts=(category_code='teacher_pay',currency='USD',amount=1000,teacher_id=teacherId)=>({category_code,currency,amount,period_start:'2026-01-01',period_end:day,teacher_id});
const input=(payroll=facts())=>({payroll,idempotency_key:crypto.randomUUID()});
const draft=async(payroll=facts())=>(await createPayroll(ctx(),input(payroll))).payroll_id;
const custom=async()=>{const code='fake_payroll_'+ulid().toLowerCase(),r=await createFinancialCategory(ctx(owner),{code,category_type:'expense',label:'Fictional salary category',account_id:'la_teacher_pay',active:true});return {...r,code};};
async function rejectedMessage(f:()=>Promise<unknown>,message:string,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code,message});expect(await snapshot()).toEqual(before);}
describe('Phase F1 manual payroll documents',()=>{
  it('preserves immutable draft versions, actor-bound exact create replay, stale revisions and cancelled history',async()=>{
    const v=input(),r=await createPayroll(ctx(),v),stable=await snapshot();expect(await createPayroll(ctx(),v)).toEqual(r);expect(await snapshot()).toEqual(stable);
    await rejectedMessage(()=>createPayroll(ctx(),{...v,payroll:{...v.payroll,amount:1001}}),'payroll replay differs');await rejectedMessage(()=>createPayroll(ctx(owner),v),'payroll replay differs');
    const revision={payroll_id:r.payroll_id,expected_version:1,payroll:{...v.payroll,amount:1200}};await revisePayroll(ctx(),revision);
    await rejectedMessage(()=>revisePayroll(ctx(),revision),'payroll draft changed');
    const cancel={payroll_id:r.payroll_id,expected_version:2,reason_code:'correction'};await cancelPayroll(ctx(),cancel);const before=await snapshot();expect(await cancelPayroll(ctx(),cancel)).toEqual({payroll_id:r.payroll_id,version:3});expect(await snapshot()).toEqual(before);
    expect(await readPayrollDraft(ctx(),r.payroll_id)).toMatchObject({teacher_id:teacherId,amount:1200,status:'cancelled'});
    expect((await rows('payroll_history')).filter(h=>h.payroll_id===r.payroll_id).sort((a,b)=>Number(a.version)-Number(b.version))).toMatchObject([{version:1,amount:1000,status:'draft'},{version:2,amount:1200,status:'draft'},{version:3,amount:1200,status:'cancelled'}]);
    expect(await rows('journal_entries')).toEqual([]);
  });
  it('requires explicit money, valid completed period, live teacher and configurable expense category; never calculates rates',async()=>{
    const v=input();
    for(const change of [{amount:0},{amount:-1},{amount:1.5},{amount:Number.MAX_SAFE_INTEGER+1},{currency:'EUR'},{period_start:'2026-01-15'},{period_end:'2026-01-16'}])
      await rejected(()=>createPayroll(ctx(),{...v,payroll:{...v.payroll,...change}}),'validation');
    await rejectedMessage(()=>createPayroll(ctx(),input(facts('teacher_pay','USD',1000,ulid()))),'payroll teacher unavailable');
    await rejectedMessage(()=>createPayroll(ctx(),input(facts('tuition'))),'expense category unavailable');
    const c=await custom(),inactive=await teacher(0),id=await draft(facts(c.code,'EGP',345,inactive));
    expect(await readPayrollDraft(ctx(),id)).toMatchObject({teacher_id:inactive,amount:345,currency:'EGP',category_code:c.code});
    await run('UPDATE teachers SET deleted_at=?2 WHERE id=?1',inactive,at);
    await rejectedMessage(()=>createPayroll(ctx(),input(facts(c.code,'EGP',345,inactive))),'payroll teacher unavailable');
    await cancelPayroll(ctx(),{payroll_id:id,expected_version:1,reason_code:'correction'});
  });
  it('owner/admin only, append-only database guards and no teacher profile fields in payroll or audit',async()=>{
    const v=input();await rejected(()=>createPayroll(ctx(sales),v),'forbidden');const id=await draft(v.payroll);
    await rejected(()=>readPayrollDraft(ctx(sales),id),'forbidden');await rejected(()=>revisePayroll(ctx(sales),{payroll_id:id,expected_version:1,payroll:v.payroll}),'forbidden');await rejected(()=>cancelPayroll(ctx(sales),{payroll_id:id,expected_version:1,reason_code:'correction'}),'forbidden');
    await expect(run('UPDATE payroll_history SET amount=1 WHERE payroll_id=?1',id)).rejects.toThrow(/billing_payroll_immutable/);
    await expect(run('DELETE FROM payroll_history WHERE payroll_id=?1',id)).rejects.toThrow(/billing_payroll_immutable/);
    await expect(run('INSERT OR REPLACE INTO payroll_documents SELECT * FROM payroll_documents WHERE id=?1',id)).rejects.toThrow(/billing_payroll_conflict/);
    const history=await readPayrollDraft(ctx(),id);expect(history).not.toHaveProperty('name');expect(history).not.toHaveProperty('user_id');
    const audit=(await rows('audit_log')).filter(a=>a.entity==='payroll_documents'||a.entity==='payroll_history');expect(audit.length).toBeGreaterThan(0);for(const a of audit)expect(String(a.after_json)).not.toMatch(/teacher_id|Fictional teacher/);
    expect(payrollPaymentInput(ctx(),{payroll_id:id,currency:'USD',amount:1,payment_date:day,idempotency_key:'fake'})).toMatchObject({amount:1,currency:'USD'});
  });
});

const feb=new Date('2026-02-15T12:00:00.000Z');
async function enable(source_type='payroll_accrual'){
  const s=await env.DB.prepare('SELECT updated_at FROM financial_source_types WHERE code=?1').bind(source_type).first<{updated_at:string}>();
  await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s!.updated_at});
}
const confirmInput=(payroll_id:string,expected_version=1,deferral_reason:string|null=null)=>({payroll_id,expected_version,deferral_reason});
const confirm=(id:string)=>confirmPayroll(ctx(owner),confirmInput(id));
const payInput=(payroll_id:string,amount:number,currency='USD',payment_date=day)=>({payroll_id,amount,currency,payment_date,idempotency_key:crypto.randomUUID()});
const voidInput=(payroll_id:string,expected_version=2)=>({payroll_id,expected_version,reason_code:'correction'});
const issues=async()=>(await reconcileLedger(ctx(owner),{limit:100,after:null})).issues;
const close=(period:string,clock=now)=>changePeriodLock(ctx(owner,env.DB,clock),{period,action:'close',expected_version:0,expected_locked:false});
const report=(period_start='2026-01-01',period_end='2026-01-31',currency='USD',category_code:string|null=null)=>readPayrollByPeriod(ctx(),{period_start,period_end,currency,category_code});
describe('Phase F2 payroll accounting',()=>{
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('recognizes salary expense once, settles partially then fully with salary payable, exact replays and no overpay',async()=>{
    const id=await draft(),v=confirmInput(id),p=payInput(id,400);
    await rejectedMessage(()=>recordPayrollPayment(ctx(),p),'confirmed payroll unavailable for payment');
    await rejected(()=>confirmPayroll(ctx(sales),v),'forbidden');await rejectedMessage(()=>confirm(id),'payroll_accrual ledger source disabled');await enable();
    const r=await confirm(id);expect((await rows('journal_lines')).filter(l=>l.entry_id===r.journal_id)).toEqual(expect.arrayContaining([expect.objectContaining({account_id:'la_teacher_pay',category_version_id:'fv_teacher_pay_1',debit:1000,credit:0,currency:'USD'}),expect.objectContaining({account_id:'la_salary_payable',category_version_id:null,debit:0,credit:1000,currency:'USD'})]));
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const stable=await snapshot();expect(await confirmPayroll(ctx(owner),v)).toEqual(r);expect(await snapshot()).toEqual(stable);
    expect(await confirmPayroll(ctx(admin),v)).toEqual(r);expect(await snapshot()).toEqual(stable);
    await rejectedMessage(()=>recordPayrollPayment(ctx(),p),'payroll_payment ledger source disabled');await enable('payroll_payment');await enable('journal_reversal');
    await rejected(()=>recordPayrollPayment(ctx(sales),p),'forbidden');await rejected(()=>voidPayroll(ctx(sales),voidInput(id)),'forbidden');await rejected(()=>readPayroll(ctx(sales),id),'forbidden');
    await rejectedMessage(()=>recordPayrollPayment(ctx(),{...p,currency:'EGP'}),'confirmed payroll unavailable for payment');await rejectedMessage(()=>recordPayrollPayment(ctx(),{...p,payment_date:'2026-01-13'}),'confirmed payroll unavailable for payment');
    const payment=await recordPayrollPayment(ctx(),p);
    expect((await rows('journal_lines')).filter(l=>l.entry_id===payment.journal_id)).toEqual(expect.arrayContaining([expect.objectContaining({account_id:'la_salary_payable',debit:400,credit:0}),expect.objectContaining({account_id:'la_cash',debit:0,credit:400})]));
    expect(await readPayroll(ctx(),id)).toMatchObject({payroll:{teacher_id:teacherId},paid_amount:400,outstanding:600,payment_status:'partial',payments:[{id:payment.payroll_payment_id,amount:400}]});
    const before=await snapshot();expect(await recordPayrollPayment(ctx(),p)).toEqual(payment);expect(await snapshot()).toEqual(before);
    await rejectedMessage(()=>recordPayrollPayment(ctx(),{...p,amount:401}),'payroll payment replay differs');await rejectedMessage(()=>recordPayrollPayment(ctx(owner),p),'payroll payment replay differs');await rejectedMessage(()=>recordPayrollPayment(ctx(),payInput(id,601)),'payroll payment exceeds outstanding');
    await rejectedMessage(()=>voidPayroll(ctx(),voidInput(id)),'paid payroll cannot be voided');
    await recordPayrollPayment(ctx(),payInput(id,600));expect(await readPayroll(ctx(),id)).toMatchObject({paid_amount:1000,outstanding:0,payment_status:'paid'});
    expect(await report()).toMatchObject({recognized_amount:1000,paid_amount:1000,categories:[{category_code:'teacher_pay',movements:expect.arrayContaining([expect.objectContaining({journal_id:r.journal_id,source_type:'payroll_accrual',recognized_amount:1000,teacher_id:teacherId}),expect.objectContaining({journal_id:payment.journal_id,source_type:'payroll_payment',recognized_amount:0,paid_amount:400})])}]});
    await rejectedMessage(()=>recordPayrollPayment(ctx(),payInput(id,1)),'payroll payment exceeds outstanding');await rejected(()=>reverseJournal(ctx(),{journal_id:payment.journal_id,posting_date:day}));expect(await issues()).toEqual([]);expect(await close('2026-01')).toMatchObject({locked:true});
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('prevents overlapping confirmed periods across currencies and concurrent confirmation; void allows replacement',async()=>{
    const a=await draft(),b=await draft(facts('teacher_pay','EGP',500)),other=await draft(facts('teacher_pay','USD',500,await teacher()));await enable();await enable('journal_reversal');
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await confirm(a);stable=await snapshot();return real.batch(stmts);};
    await expect(confirmPayroll(ctx(owner,proxy),confirmInput(b))).rejects.toMatchObject({code:'conflict'});expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);
    await rejectedMessage(()=>confirm(b),'payroll period overlaps confirmed document');await confirm(other);
    await voidPayroll(ctx(),voidInput(a));await confirm(b);expect(await readPayroll(ctx(),b)).toMatchObject({payroll:{status:'confirmed',currency:'EGP'}});
    expect(await issues()).toEqual([]);
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('defers closed-period recognition explicitly and rejects payment in the locked month or before posting',async()=>{
    const id=await draft();await enable();await enable('payroll_payment');await close('2026-01');
    await rejectedMessage(()=>confirm(id),'payroll period locked; explicit deferral required');await rejectedMessage(()=>confirmPayroll(ctx(owner),confirmInput(id,1,'late_salary')),'no eligible next open period within review limit');
    const r=await confirmPayroll(ctx(owner,env.DB,feb),confirmInput(id,1,'late_salary'));
    expect(await readPayroll(ctx(),id)).toMatchObject({payroll:{period_start:'2026-01-01',period_end:day,posting_date:'2026-02-01',journal_id:r.journal_id}});
    await rejectedMessage(()=>recordPayrollPayment(ctx(admin,env.DB,feb),payInput(id,100)),'confirmed payroll unavailable for payment');
    await recordPayrollPayment(ctx(admin,env.DB,feb),payInput(id,100,'USD','2026-02-15'));await close('2026-02',feb);
    await rejectedMessage(()=>recordPayrollPayment(ctx(admin,env.DB,feb),payInput(id,100,'USD','2026-02-15')),'payroll payment period locked');
    expect(await report()).toMatchObject({recognized_amount:0,paid_amount:0});expect(await report('2026-02-01','2026-02-28')).toMatchObject({recognized_amount:1000,paid_amount:100});expect(await issues()).toEqual([]);
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('retirement and teacher deactivation preserve confirmed history and permit exact unpaid reversal in current open month',async()=>{
    const c=await custom(),id=await draft(facts(c.code,'EGP',750));await enable();await enable('journal_reversal');const r=await confirm(id);
    await reviseFinancialCategory(ctx(owner),{category_id:c.category_id,expected_version:1,label:'Retired fictional category',account_id:'la_teacher_pay',active:false});
    await run('UPDATE teachers SET active=0,deleted_at=?2 WHERE id=?1',teacherId,at);
    await close('2026-01');await rejectedMessage(()=>voidPayroll(ctx(),voidInput(id)),'payroll void period locked or unavailable');
    const reversed=await voidPayroll(ctx(admin,env.DB,feb),voidInput(id)),all=await rows('journal_lines'),original=all.filter(l=>l.entry_id===r.journal_id),inverse=all.filter(l=>l.entry_id===reversed.journal_id);
    expect(original).toHaveLength(2);expect(inverse).toHaveLength(2);for(const l of original)expect(inverse).toContainEqual(expect.objectContaining({account_id:l.account_id,category_version_id:l.category_version_id,currency:l.currency,debit:l.credit,credit:l.debit,reverses_line_id:l.id}));
    expect(await readPayroll(ctx(),id)).toMatchObject({payroll:{status:'voided',teacher_id:teacherId,category_version_id:c.version_id,period_end:day,posting_date:'2026-02-15'},paid_amount:0,outstanding:0,payment_status:'not_payable'});
    expect(await report('2026-01-01','2026-01-31','EGP',c.code)).toMatchObject({recognized_amount:750});expect(await report('2026-02-01','2026-02-28','EGP',c.code)).toMatchObject({recognized_amount:-750});
    const stable=await snapshot();expect(await voidPayroll(ctx(owner,env.DB,feb),voidInput(id))).toEqual(reversed);expect(await snapshot()).toEqual(stable);expect(await issues()).toEqual([]);
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('rolls back late confirmation failure and rejects deleted teacher at confirmation',async()=>{
    const id=await draft();await enable();const before=await snapshot();
    await run("CREATE TRIGGER test_payroll_confirm_fail BEFORE INSERT ON payroll_history WHEN NEW.status='confirmed' BEGIN SELECT RAISE(ABORT,'test payroll rollback'); END");
    try{await expect(confirm(id)).rejects.toThrow(/test payroll rollback/);expect(await snapshot()).toEqual(before);}finally{await run('DROP TRIGGER test_payroll_confirm_fail');}
    await run('UPDATE teachers SET deleted_at=?2 WHERE id=?1',teacherId,at);await rejectedMessage(()=>confirm(id),'payroll teacher unavailable');
    await cancelPayroll(ctx(),{payroll_id:id,expected_version:1,reason_code:'correction'});
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('payment race and paid-void race preserve winner; exact concurrent payment retry is read-only',async()=>{
    const id=await draft();await enable();await enable('payroll_payment');await enable('journal_reversal');await confirm(id);
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await recordPayrollPayment(ctx(),payInput(id,600));stable=await snapshot();return real.batch(stmts);};
    await expect(recordPayrollPayment(ctx(admin,proxy),payInput(id,600))).rejects.toMatchObject({code:'conflict'});expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);
    const other=await draft(facts('teacher_pay','USD',1000,await teacher()));await confirm(other);
    proxy.batch=async stmts=>{await recordPayrollPayment(ctx(),payInput(other,100));stable=await snapshot();return real.batch(stmts);};
    await expect(voidPayroll(ctx(admin,proxy),voidInput(other))).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(stable);
    const v=payInput(id,200);let winner:Awaited<ReturnType<typeof recordPayrollPayment>>|undefined;
    proxy.batch=async stmts=>{winner=await recordPayrollPayment(ctx(),v);stable=await snapshot();return real.batch(stmts);};
    expect(await recordPayrollPayment(ctx(admin,proxy),v)).toEqual(winner);expect(winner).toBeDefined();expect(await snapshot()).toEqual(stable);expect(await readPayroll(ctx(),id)).toMatchObject({paid_amount:800,outstanding:200});expect(await issues()).toEqual([]);
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('reconciliation recognizes orphan payroll accrual, blocks close, and exact confirm binds the posted journal',async()=>{
    const id=await draft();await enable();
    const r=await postJournal(ctx(),{source_type:'payroll_accrual',source_id:id,posting_kind:'confirm',posting_date:day,currency:'USD',reversal_of:null,lines:[{account_id:'la_teacher_pay',category_version_id:'fv_teacher_pay_1',currency:'USD',debit:1000,credit:0,reverses_line_id:null},{account_id:'la_salary_payable',category_version_id:null,currency:'USD',debit:0,credit:1000,reverses_line_id:null}]});
    expect(await issues()).toContainEqual({source_type:'payroll_accrual',source_id:id,issue:'orphan'});await rejected(()=>close('2026-01'));expect((await confirm(id)).journal_id).toBe(r.journal_id);expect(await issues()).toEqual([]);expect(await close('2026-01')).toMatchObject({locked:true});
  });
});

describe('قرار 4: بوابة الموافقات على تدفق المرتبات',()=>{
  it('المنشئ لا يعتمد بنفسه مهما كان المبلغ',async()=>{
    const id=await draft();
    await rejectedMessage(()=>confirmPayroll(ctx(admin),confirmInput(id)),'المنشئ لا يعتمد بنفسه','forbidden');
  });
  it('الإدارة فوق حد المالك تترفض برسالة واضحة والعملية تستنى المالك',async()=>{
    // USD 20000 = 10,000 جنيه بسعر الاختبار (50 جنيه للدولار) — فوق حد 5000 جنيه.
    const id=(await createPayroll(ctx(owner),input(facts('teacher_pay','USD',20000)))).payroll_id;
    await rejectedMessage(()=>confirmPayroll(ctx(admin),{...confirmInput(id),approval_reason:'مرتب يناير'}),'العملية فوق حد المالك — محتاجة موافقة المالك نفسه.','forbidden');
  });
  it('الإدارة تحت الحد محتاجة سبب مكتوب، وبسبب مكتوب الاعتماد بيمشي',async()=>{
    // USD 1000 = 500 جنيه — تحت الحد.
    const id=(await createPayroll(ctx(owner),input())).payroll_id;
    await rejectedMessage(()=>confirmPayroll(ctx(admin),confirmInput(id)),'سبب الموافقة مطلوب (3 حروف على الأقل).','validation');
    await enable();
    const r=await confirmPayroll(ctx(admin),{...confirmInput(id),approval_reason:'مرتب شهر يناير — المالك مسافر'});
    expect(r.version).toBe(2);
    const req=await env.DB.prepare("SELECT * FROM finance_approval_requests WHERE operation_type='payroll' AND operation_id=?1").bind(id).first() as Record<string,unknown>;
    expect(req).toMatchObject({required_role:'admin',prepared_by:'user:u_owner',amount_minor:1000,amount_egp_minor:50000,egp_rate_scaled:50000000});
    const dec=await env.DB.prepare('SELECT * FROM finance_approvals WHERE request_id=?1').bind(req.id).first() as Record<string,unknown>;
    expect(dec).toMatchObject({decision:'approved',decided_by:'user:u_admin',reason_text:'مرتب شهر يناير — المالك مسافر'});
  });
  it('المسودة بتتقفل للتعديل بعد تسجيل طلب الاعتماد',async()=>{
    const id=await draft();
    const c=ctx(owner);
    await approveWithinLimit(c,{operation_type:'payroll',operation_id:id,operation_version:2,currency:'USD',amount_minor:1000,prepared_by:'user:u_admin',on_date:day});
    await c.tx.commit();
    await rejectedMessage(()=>revisePayroll(ctx(),{payroll_id:id,expected_version:1,payroll:facts('teacher_pay','USD',1200)}),'المسودة اتقدمت للاعتماد ومقفولة للتعديل. أي تعديل محتاج مسودة جديدة بطلب موافقة جديد.');
  });
});

describe('قرار أحمد 6 ديسمبر (8:35 م): المحاسب يجهّز والمالك/الإدارة يعتمد — المرتبات',()=>{
  const accountant:Principal={kind:'user',userId:'u_accountant',role:'accountant'};
  const addAccountant=()=>run("INSERT INTO users (id,name,username,email,password_hash,role,role_key,active,created_at,updated_at) VALUES ('u_accountant','محاسب تجريبي','u_accountant','u_accountant@example.invalid','x','coordinator','accountant',1,?1,?1)",at);
  it('المحاسب ينشئ ويعدّل ويطلب الاعتماد ← المسودة تتقفل ← مايعتمدش بنفسه ← المالك يعتمد',async()=>{
    await addAccountant();await enable();
    const id=(await createPayroll(ctx(accountant),input())).payroll_id;
    expect(await revisePayroll(ctx(accountant),{payroll_id:id,expected_version:1,payroll:facts('teacher_pay','USD',1200)})).toEqual({payroll_id:id,version:2});
    const r=await requestApproval(ctx(accountant),{operation_type:'payroll',operation_id:id});
    expect(r).toMatchObject({locked:true,required_role:'admin'});
    const req=await env.DB.prepare("SELECT * FROM finance_approval_requests WHERE operation_type='payroll' AND operation_id=?1").bind(id).first() as Record<string,unknown>;
    expect(req).toMatchObject({requested_by:'user:u_accountant',prepared_by:'user:u_accountant',operation_version:3});
    const summary=JSON.parse(String(req.summary_json));
    expect(summary).toMatchObject({draft_version:2,first_version:false,facts:{amount:1200,currency:'USD'},changes:[{field:'amount',before:1000,after:1200}]});
    await expect(revisePayroll(ctx(accountant),{payroll_id:id,expected_version:2,payroll:facts('teacher_pay','USD',1300)})).rejects.toMatchObject({code:'conflict'});
    await expect(confirmPayroll(ctx(accountant),confirmInput(id,2))).rejects.toMatchObject({code:'forbidden'});
    const done=await confirmPayroll(ctx(owner),confirmInput(id,2));
    expect(done.version).toBe(3);
    const dec=await env.DB.prepare('SELECT decided_by,decision FROM finance_approvals WHERE request_id=?1').bind(req.id).first();
    expect(dec).toMatchObject({decided_by:'user:u_owner',decision:'approved'});
  });
});

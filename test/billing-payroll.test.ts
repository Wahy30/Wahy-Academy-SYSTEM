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
import { createFinancialCategory,reviseFinancialCategory } from '../src/modules/billing/ledger-catalog';
import { resetFamilies } from './support/families-harness';
const at='2026-01-15T12:00:00.000Z',now=new Date(at),day='2026-01-14';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};}
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const tables=['payroll_payments','payroll_history','payroll_documents'];
const snapshot=()=>Promise.all([...tables,'audit_log','journal_entries','journal_lines','period_lock_actions'].map(rows));
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
async function cleanup(){
  const db=env.DB,names=[...tables.map(t=>'billing_'+t+'_no_delete'),'ledger_financial_category_history_no_delete','ledger_financial_categories_no_delete'],defs=await Promise.all(names.map(n=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(defs.some(d=>!d?.sql))throw Error('missing payroll cleanup guard');
  await db.batch([...names.map(n=>db.prepare('DROP TRIGGER '+n)),...tables.map(t=>db.prepare('DELETE FROM '+t)),db.prepare("DELETE FROM financial_category_history WHERE category_id IN (SELECT id FROM financial_categories WHERE code GLOB 'fake_payroll_*')"),db.prepare("DELETE FROM financial_categories WHERE code GLOB 'fake_payroll_*'"),...defs.map(d=>db.prepare(d!.sql))]);
}
let teacherId:string;
async function teacher(active=1){
  const id=ulid();await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,active,created_at,updated_at) VALUES(?1,'Fictional teacher','male',600,?2,?3,?3)",id,active,at);return id;
}
beforeEach(async()=>{await cleanup();await resetFamilies();teacherId=await teacher();});afterEach(cleanup);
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

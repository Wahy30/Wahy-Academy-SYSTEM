import { beforeAll,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { createPayroll,readPayrollDraft,revisePayroll,cancelPayroll } from '../src/modules/billing/payroll';
import { createStaffPayroll,reviseStaffPayroll,cancelStaffPayroll,readStaffPayrollDraft } from '../src/modules/billing/staff-payroll';
import { createStaffMember,reviseDepartment } from '../src/modules/billing/departments';
import { PRIVACY_REGISTRY,isFamilySubject } from '../src/worker/privacy';
import { env,ctx,owner,admin,resetFamilies,run,stmt,rows,teacher,ulid,competingBatch } from './support/accounting-review-2';

beforeAll(resetFamilies,120000);
const name='Fictional Staff Private Label';
const member=async(department_code='sales',active=true,user_id:string|null=null)=>(await createStaffMember(ctx(admin),{department_code,active,user_id,teacher_id:null,display_label:user_id===null?name:null})).id;
const facts=(staff_member_id:string,extra:Record<string,unknown>={})=>({staff_member_id,currency:'USD',amount:1000,period_start:'2026-01-01',period_end:'2026-01-15',...extra});
const request=(payroll:ReturnType<typeof facts>)=>({payroll,idempotency_key:crypto.randomUUID()});
const create=async(id:string,extra:Record<string,unknown>={})=>createStaffPayroll(ctx(admin),request(facts(id,extra)));
const snapshot=()=>Promise.all(['staff_payroll_documents','staff_payroll_history','payroll_documents','payroll_history','payroll_payments','journal_entries','journal_lines','audit_log','events','jobs'].map(rows));
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('characterizes existing teacher drafts: inactive eligible, overlap allowed until confirmation, exact replay and cancellation',async()=>{
  const t=await teacher();await run('UPDATE teachers SET active=0 WHERE id=?1',t);
  const payroll={teacher_id:t,category_code:'teacher_pay',currency:'USD',amount:1000,period_start:'2026-01-01',period_end:'2026-01-15'},v={payroll,idempotency_key:crypto.randomUUID()};
  const a=await createPayroll(ctx(admin),v),before=await snapshot();expect(await createPayroll(ctx(admin),v)).toEqual(a);expect(await snapshot()).toEqual(before);
  await rejected(()=>createPayroll(ctx(owner),v));
  const b=await createPayroll(ctx(admin),{payroll:{...payroll,currency:'EGP'},idempotency_key:crypto.randomUUID()});expect(b.payroll_id).not.toBe(a.payroll_id);
  expect(await revisePayroll(ctx(admin),{payroll_id:a.payroll_id,expected_version:1,payroll:{...payroll,amount:1100}})).toMatchObject({version:2});
  await run("UPDATE teachers SET deleted_at='2026-03-01T00:00:00.000Z' WHERE id=?1",t);
  await rejected(()=>createPayroll(ctx(admin),{payroll,idempotency_key:crypto.randomUUID()}));
  await cancelPayroll(ctx(admin),{payroll_id:a.payroll_id,expected_version:2,reason_code:'correction'});
  expect(await readPayrollDraft(ctx(admin),a.payroll_id)).toMatchObject({teacher_id:t,status:'cancelled',amount:1100,version:3});
  expect(await rows('staff_payroll_documents')).toEqual([]);expect(await rows('journal_entries')).toEqual([]);
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('staff immutable versions, replay original facts, explicit money, historical classification and no identity in audit',async()=>{
  const id=await member(),v=request(facts(id)),a=await createStaffPayroll(ctx(admin),v),stable=await snapshot();
  expect(await createStaffPayroll(ctx(admin),v)).toEqual(a);expect(await snapshot()).toEqual(stable);
  await rejected(()=>createStaffPayroll(ctx(owner),v));await rejected(()=>createStaffPayroll(ctx(admin),{...v,payroll:{...v.payroll,amount:1001}}));
  for(const change of [{amount:0},{amount:-0},{amount:-1},{amount:0.5},{amount:Number.MAX_SAFE_INTEGER+1},{currency:'EUR'},{currency:null},{period_end:'2026-04-01'},{period_end:'2026-02-01'},{period_start:'2026-01-16'},{period_end:'2026-02-30'}])
    await rejected(()=>createStaffPayroll(ctx(admin),request(facts(id,change))),'validation');
  const rev={payroll_id:a.payroll_id,expected_version:1,payroll:facts(id,{amount:1200})};
  expect(await reviseStaffPayroll(ctx(owner),rev)).toEqual({payroll_id:a.payroll_id,version:2});await rejected(()=>reviseStaffPayroll(ctx(admin),rev));
  expect(await readStaffPayrollDraft(ctx(owner),a.payroll_id)).toMatchObject({staff_member_id:id,department_code:'sales',department_version:1,counts_as_acquisition_cost:1,category_code:'commissions',amount:1200,version:2,status:'draft',journal_id:null});
  const cancel={payroll_id:a.payroll_id,expected_version:2,reason_code:'correction'};
  await rejected(()=>cancelStaffPayroll(ctx(admin),{...cancel,reason_code:'unknown'}),'validation');
  expect(await cancelStaffPayroll(ctx(admin),cancel)).toMatchObject({version:3});
  const saved=await snapshot();expect(await cancelStaffPayroll(ctx(admin),cancel)).toMatchObject({version:3});expect(await createStaffPayroll(ctx(admin),v)).toEqual(a);expect(await snapshot()).toEqual(saved);
  expect((await rows('staff_payroll_history')).filter(h=>h.payroll_id===a.payroll_id).sort((x,y)=>Number(x.version)-Number(y.version))).toMatchObject([{version:1,amount:1000,status:'draft'},{version:2,amount:1200,status:'draft'},{version:3,amount:1200,status:'cancelled'}]);
  expect(await readStaffPayrollDraft(ctx(admin),a.payroll_id)).not.toHaveProperty('display_label');
  const audit=(await rows('audit_log')).filter(x=>String(x.entity).startsWith('staff_payroll_'));expect(audit.length).toBeGreaterThan(0);expect(JSON.stringify(audit)).not.toMatch(/staff_member_id|display_label|Fictional Staff Private Label/);
  for(const t of ['staff_payroll_documents','staff_payroll_history']){expect(PRIVACY_REGISTRY[t]?.subject).toBe('staff');expect(isFamilySubject(PRIVACY_REGISTRY[t]!)).toBe(false);expect(PRIVACY_REGISTRY[t]?.appendOnly).toBe(true);}
  expect(await rows('journal_entries')).toEqual([]);expect(await rows('journal_lines')).toEqual([]);
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('owner/admin only on every operation, no teacher backend or caller department override',async()=>{
  const id=await member('marketing'),v=request(facts(id)),a=await createStaffPayroll(ctx(owner),v);
  const roles=['sales','marketing','coordinator','teacher'] as const;
  const denied:Principal[]=[...roles.map(role=>({kind:'user' as const,userId:'u_'+role,role})),{kind:'service',tokenId:'fake',scopes:['billing.recordPayment']}];
  for(const p of denied){
    await rejected(async()=>createStaffPayroll(ctx(p),v),'forbidden');await rejected(async()=>readStaffPayrollDraft(ctx(p),a.payroll_id),'forbidden');
    await rejected(async()=>reviseStaffPayroll(ctx(p),{payroll_id:a.payroll_id,expected_version:1,payroll:v.payroll}),'forbidden');
    await rejected(async()=>cancelStaffPayroll(ctx(p),{payroll_id:a.payroll_id,expected_version:1,reason_code:'correction'}),'forbidden');
  }
  const t=await teacher(),link=await createStaffMember(ctx(admin),{department_code:'teachers',active:true,user_id:null,teacher_id:t,display_label:null});
  await rejected(()=>createStaffPayroll(ctx(admin),request(facts(link.id))));
  await rejected(()=>createStaffPayroll(ctx(admin),request(facts(ulid()))));
  await rejected(()=>createStaffPayroll(ctx(admin),request(facts(id,{department_code:'sales'}))),'validation');
  await rejected(()=>createStaffPayroll(ctx(admin),request(facts(id,{category_code:'commissions'}))),'validation');
  const other=await member('sales');await rejected(()=>reviseStaffPayroll(ctx(admin),{payroll_id:a.payroll_id,expected_version:1,payroll:facts(other)}));
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('inclusive period reservations across currencies, distinct staff, cancellation and DB guards',async()=>{
  const id=await member('sales'),a=await create(id);
  await rejected(()=>create(id,{currency:'EGP',period_start:'2026-01-15',period_end:'2026-01-20'}));
  const b=await create(id,{currency:'EGP',period_start:'2026-01-16',period_end:'2026-01-20'});
  await rejected(()=>reviseStaffPayroll(ctx(admin),{payroll_id:b.payroll_id,expected_version:1,payroll:facts(id,{period_start:'2026-01-14',period_end:'2026-01-20'})}));
  const other=await member('marketing');await create(other);
  const before=await snapshot();
  await expect(run('UPDATE staff_payroll_history SET amount=1 WHERE payroll_id=?1',a.payroll_id)).rejects.toThrow(/billing_staff_payroll_immutable/);
  await expect(run('DELETE FROM staff_payroll_history WHERE payroll_id=?1',a.payroll_id)).rejects.toThrow(/billing_staff_payroll_immutable/);
  await expect(run('DELETE FROM staff_payroll_documents WHERE id=?1',a.payroll_id)).rejects.toThrow(/billing_staff_payroll_immutable/);
  await expect(run('INSERT OR REPLACE INTO staff_payroll_documents SELECT * FROM staff_payroll_documents WHERE id=?1',a.payroll_id)).rejects.toThrow(/billing_staff_payroll_conflict/);
  await expect(run('INSERT OR REPLACE INTO staff_payroll_history SELECT * FROM staff_payroll_history WHERE payroll_id=?1',a.payroll_id)).rejects.toThrow(/billing_staff_payroll_conflict/);
  const cols='id,payroll_id,version,status,staff_member_id,staff_member_version,department_code,department_version,counts_as_acquisition_cost,category_code,currency,amount,period_start,period_end,created_at,created_by';
  const raw=(version:number,dept='sales',start='2026-01-16',end='2026-01-20')=>run('INSERT INTO staff_payroll_history('+cols+') SELECT ?2,payroll_id,?3,status,staff_member_id,staff_member_version,?4,department_version,counts_as_acquisition_cost,category_code,currency,amount,?5,?6,created_at,created_by FROM staff_payroll_state WHERE payroll_id=?1',a.payroll_id,ulid(),version,dept,start,end);
  await expect(raw(3)).rejects.toThrow(/billing_staff_payroll_conflict/);await expect(raw(2)).rejects.toThrow(/billing_staff_payroll_conflict/);await expect(raw(2,'marketing','2026-01-01','2026-01-15')).rejects.toThrow(/billing_staff_payroll_conflict/);
  expect(await snapshot()).toEqual(before);
  await cancelStaffPayroll(ctx(admin),{payroll_id:a.payroll_id,expected_version:1,reason_code:'duplicate'});expect(await create(id,{currency:'EGP'})).toMatchObject({version:1});
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('inactive earned pay, deleted identity, config and overlapping-write races, exact concurrent replay',async()=>{
  const inactive=await member('sales',false,'u_sales');await run("UPDATE users SET active=0 WHERE id='u_sales'");
  const a=await create(inactive);expect(await readStaffPayrollDraft(ctx(admin),a.payroll_id)).toMatchObject({amount:1000});
  await run("UPDATE users SET deleted_at='2026-03-01T00:00:00.000Z' WHERE id='u_sales'");
  await rejected(()=>create(inactive,{period_start:'2026-02-01',period_end:'2026-02-28'}));
  await rejected(()=>reviseStaffPayroll(ctx(admin),{payroll_id:a.payroll_id,expected_version:1,payroll:facts(inactive,{amount:1400})}));
  await cancelStaffPayroll(ctx(admin),{payroll_id:a.payroll_id,expected_version:1,reason_code:'correction'});
  const doomed=await member('sales',true,'u_sales2'),before=await snapshot();
  const deletion=competingBatch(async()=>{await run("UPDATE users SET deleted_at='2026-03-01T00:00:00.000Z' WHERE id='u_sales2'");});
  await expect(createStaffPayroll(ctx(admin,deletion),request(facts(doomed)))).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(before);
  const id=await member('marketing'),v=request(facts(id));let winner:Awaited<ReturnType<typeof createStaffPayroll>>|undefined;
  const replayDb=competingBatch(async()=>{winner=await createStaffPayroll(ctx(admin),v);});
  const replayed=await createStaffPayroll(ctx(admin,replayDb),v);expect(winner).toBeDefined();expect(replayed).toEqual(winner);
  expect((await rows('staff_payroll_documents')).filter(x=>x.id===winner!.payroll_id)).toHaveLength(1);
  const rev={payroll_id:winner!.payroll_id,expected_version:1,payroll:facts(id,{amount:1200})};
  const revisionDb=competingBatch(async()=>{await reviseStaffPayroll(ctx(admin),rev);});
  await expect(reviseStaffPayroll(ctx(owner,revisionDb),{...rev,payroll:facts(id,{amount:1300})})).rejects.toMatchObject({code:'conflict'});
  expect(await readStaffPayrollDraft(ctx(admin),winner!.payroll_id)).toMatchObject({version:2,amount:1200});
  const another=await member('marketing'),conflictDb=competingBatch(async()=>{await create(another);});
  await expect(createStaffPayroll(ctx(admin,conflictDb),request(facts(another,{currency:'EGP'})))).rejects.toMatchObject({code:'conflict'});
  expect((await rows('staff_payroll_history')).filter(x=>x.staff_member_id===another)).toHaveLength(1);
  const configMember=await member('marketing'),configDb=competingBatch(async()=>{await reviseDepartment(ctx(owner),{code:'marketing',label_ar:'التسويق',expense_category_code:'marketing',counts_as_acquisition_cost:false,active:true,payroll_backend:'staff',expected_version:1});});
  await expect(createStaffPayroll(ctx(admin,configDb),request(facts(configMember)))).rejects.toMatchObject({code:'conflict'});
  expect((await rows('staff_payroll_history')).filter(x=>x.staff_member_id===configMember)).toEqual([]);
  expect(await readStaffPayrollDraft(ctx(admin),winner!.payroll_id)).toMatchObject({department_version:1,counts_as_acquisition_cost:1});
  const fresh=await create(configMember);expect(await readStaffPayrollDraft(ctx(admin),fresh.payroll_id)).toMatchObject({department_version:2,counts_as_acquisition_cost:0});
  expect(await rows('journal_entries')).toEqual([]);expect(await rows('journal_lines')).toEqual([]);
},120000);

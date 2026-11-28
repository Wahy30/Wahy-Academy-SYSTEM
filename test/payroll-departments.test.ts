import { beforeAll,expect,it } from 'vitest';
import { createDepartment,reviseDepartment,listDepartments,createStaffMember,listStaffMembers } from '../src/modules/billing/departments';
import { createFinancialCategory } from '../src/modules/billing/ledger-catalog';
import { PRIVACY_REGISTRY,isFamilySubject } from '../src/worker/privacy';
import { PERSONAL_FIELDS } from '../src/worker/personal-fields';
import { env,ctx,owner,admin,resetFamilies,run,stmt,rows,teacher,competingBatch } from './support/accounting-review-2';

beforeAll(resetFamilies,120000);
const input={code:'support',label_ar:'الدعم',expense_category_code:'fake_support_salary',counts_as_acquisition_cost:false,active:true,payroll_backend:'staff'};
const member={user_id:null,teacher_id:null,display_label:'موظف تجريبي',department_code:'support',active:true};
const snapshot=async()=>[(await stmt('SELECT * FROM departments ORDER BY code').all()).results,await rows('staff_members'),await rows('audit_log'),await rows('journal_entries'),await rows('journal_lines')];
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('unconfirmed seeds, data-driven future department, owner-only versioned configuration',async()=>{
  const seeds=await listDepartments(ctx(admin));
  expect(seeds.map(r=>r.code)).toEqual(['accountants','administration','marketing','owners','sales','teachers']);
  expect(seeds.filter(r=>r.counts_as_acquisition_cost===1).map(r=>r.code)).toEqual(['marketing','sales']);
  expect(seeds.find(r=>r.code==='teachers')).toMatchObject({payroll_backend:'teacher',expense_category_code:'teacher_pay'});
  expect((await stmt('SELECT created_by,updated_by FROM departments').all()).results.every(r=>r.created_by==='system:unconfirmed_seed'&&r.updated_by==='system:unconfirmed_seed')).toBe(true);
  await rejected(()=>createDepartment(ctx(admin),input),'forbidden');
  await rejected(()=>createDepartment(ctx(owner),input)); // no such category
  for(const key of ['ads','teacher_pay'])await rejected(()=>createDepartment(ctx(owner),{...input,expense_category_code:key}),'validation');
  await createFinancialCategory(ctx(owner),{code:input.expense_category_code,category_type:'expense',label:'Fictional support salaries',account_id:'la_admin_pay',active:true});
  expect(await createDepartment(ctx(owner),input)).toEqual({code:'support',version:1});
  expect((await listDepartments(ctx(admin))).find(r=>r.code==='support')).toMatchObject({label_ar:'الدعم',version:1});
  await rejected(()=>createDepartment(ctx(owner),input));
  await rejected(()=>reviseDepartment(ctx(admin),{...input,expected_version:1}),'forbidden');
  expect(await reviseDepartment(ctx(owner),{...input,label_ar:'الدعم الفني',expected_version:1})).toEqual({code:'support',version:2});
  await rejected(()=>reviseDepartment(ctx(owner),{...input,expected_version:1}));
  await rejected(()=>reviseDepartment(ctx(owner),{...input,payroll_backend:'teacher',expense_category_code:'teacher_pay',expected_version:2}));
  const before=await snapshot();await expect(run("DELETE FROM departments WHERE code='support'")).rejects.toThrow(/billing_department_conflict/);
  await expect(run("INSERT OR REPLACE INTO departments SELECT * FROM departments WHERE code='support'")).rejects.toThrow(/billing_department_conflict/);
  await expect(run("UPDATE departments SET version=version+2 WHERE code='support'")).rejects.toThrow(/billing_department_conflict/);
  expect(await snapshot()).toEqual(before);
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('staff and teacher identity uniqueness, canonical names, privacy and no financial writes',async()=>{
  const f=await createStaffMember(ctx(admin),member);
  expect((await listStaffMembers(ctx(owner),'support')).find(r=>r.id===f.id)).toMatchObject({display_label:member.display_label,version:1});
  const linked={...member,display_label:null,user_id:'u_sales'};
  const l=await createStaffMember(ctx(admin),linked);
  expect((await listStaffMembers(ctx(admin),'support')).find(r=>r.id===l.id)).toMatchObject({display_label:'Fake sales'});
  await rejected(()=>createStaffMember(ctx(owner),linked));
  const t=await teacher(),teacherMember={...member,display_label:null,department_code:'teachers',teacher_id:t};
  await rejected(()=>createStaffMember(ctx(admin),{...teacherMember,department_code:'support'}));
  await rejected(()=>createStaffMember(ctx(owner),{...teacherMember,user_id:'u_admin'}));
  const m=await createStaffMember(ctx(admin),teacherMember);
  await rejected(()=>createStaffMember(ctx(owner),teacherMember));
  expect((await listStaffMembers(ctx(admin),'teachers')).find(r=>r.id===m.id)).toMatchObject({teacher_id:t,display_label:'Fake review teacher'});
  await expect(run('UPDATE teachers SET user_id=?2 WHERE id=?1',t,'u_sales')).rejects.toThrow(/billing_department_conflict/);
  const u=await teacher(),db=competingBatch(async()=>{await run('UPDATE teachers SET user_id=?2 WHERE id=?1',u,'u_sales2');});
  await expect(createStaffMember(ctx(admin,db),{...linked,user_id:'u_sales2'})).rejects.toMatchObject({code:'conflict'});
  expect(await stmt("SELECT id FROM staff_members WHERE user_id='u_sales2'").first()).toBeNull();
  for(const p of [{kind:'user',userId:'u_sales',role:'sales'} as const,{kind:'service',tokenId:'fake',scopes:['billing.recordPayment']} as import('../src/contracts/api').Principal]){
    // authorize may reject before service; both paths must remain forbidden.
    await rejected(async()=>listDepartments(ctx(p)),'forbidden');
    await rejected(async()=>listStaffMembers(ctx(p),'support'),'forbidden');
  }
  expect(PRIVACY_REGISTRY.staff_members?.subject).toBe('staff');expect(isFamilySubject(PRIVACY_REGISTRY.staff_members!)).toBe(false);
  expect(PERSONAL_FIELDS).toContain('display_label');
  expect(JSON.stringify(await rows('audit_log'))).not.toContain(member.display_label);
  expect(await rows('journal_entries')).toEqual([]);expect(await rows('journal_lines')).toEqual([]);
},120000);

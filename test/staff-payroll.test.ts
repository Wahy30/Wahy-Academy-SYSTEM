import { beforeAll,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { createPayroll,readPayrollDraft,revisePayroll,cancelPayroll } from '../src/modules/billing/payroll';
import { createStaffPayroll,reviseStaffPayroll,cancelStaffPayroll,readStaffPayrollDraft,listStaffPayroll } from '../src/modules/billing/staff-payroll';
import { createStaffMember,reviseDepartment } from '../src/modules/billing/departments';
import { PRIVACY_REGISTRY,isFamilySubject } from '../src/worker/privacy';
import { env,ctx,owner,admin,resetFamilies,run,stmt,rows,teacher,ulid,competingBatch,invoice,active } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { authorize } from '../src/worker/rbac';
// م229 (رِلي المنسق 3:21:01 م، بندا 2+4): مرتبات العاملين على scope payroll.* — الأدمن مسودة بس، وbilling.recordPayment لوحده مش كفاية.
const pctx=(p:Principal=admin,db?:unknown)=>({...ctx(p,db as never),auth:authorize(p,'payroll.manage')!});
const prctx=(p:Principal=admin,db?:unknown)=>({...ctx(p,db as never),auth:authorize(p,'payroll.read')!});

beforeAll(resetFamilies,120000);
const name='Fictional Staff Private Label';
const member=async(department_code='marketing',active=true,user_id:string|null=null)=>(await createStaffMember(ctx(admin),{department_code,active,user_id,teacher_id:null,display_label:user_id===null?name:null})).id;
const facts=(staff_member_id:string,extra:Record<string,unknown>={})=>({staff_member_id,pay_type:'fixed_salary',currency:'USD',amount:1000,period_start:'2026-01-01',period_end:'2026-01-15',...extra});
const request=(payroll:ReturnType<typeof facts>)=>({payroll,idempotency_key:crypto.randomUUID()});
const create=async(id:string,extra:Record<string,unknown>={})=>createStaffPayroll(pctx(admin),request(facts(id,extra)));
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
  const id=await member(),v=request(facts(id)),a=await createStaffPayroll(pctx(admin),v),stable=await snapshot();
  expect(await createStaffPayroll(pctx(admin),v)).toEqual(a);expect(await snapshot()).toEqual(stable);
  await rejected(()=>createStaffPayroll(pctx(owner),v));await rejected(()=>createStaffPayroll(pctx(admin),{...v,payroll:{...v.payroll,amount:1001}}));
  for(const change of [{amount:0},{amount:-0},{amount:-1},{amount:0.5},{amount:Number.MAX_SAFE_INTEGER+1},{currency:'EUR'},{currency:null},{period_end:'2026-04-01'},{period_end:'2026-02-01'},{period_start:'2026-01-16'},{period_end:'2026-02-30'}])
    await rejected(()=>createStaffPayroll(pctx(admin),request(facts(id,change))),'validation');
  const rev={payroll_id:a.payroll_id,expected_version:1,payroll:facts(id,{amount:1200})};
  expect(await reviseStaffPayroll(pctx(owner),rev)).toEqual({payroll_id:a.payroll_id,version:2});await rejected(()=>reviseStaffPayroll(pctx(admin),rev));
  expect(await readStaffPayrollDraft(prctx(owner),a.payroll_id)).toMatchObject({staff_member_id:id,department_code:'marketing',department_version:1,counts_as_acquisition_cost:1,category_code:'marketing',amount:1200,version:2,status:'draft',journal_id:null});
  const cancel={payroll_id:a.payroll_id,expected_version:2,reason_code:'correction'};
  await rejected(()=>cancelStaffPayroll(pctx(admin),{...cancel,reason_code:'unknown'}),'validation');
  expect(await cancelStaffPayroll(pctx(admin),cancel)).toMatchObject({version:3});
  const saved=await snapshot();expect(await cancelStaffPayroll(pctx(admin),cancel)).toMatchObject({version:3});expect(await createStaffPayroll(pctx(admin),v)).toEqual(a);expect(await snapshot()).toEqual(saved);
  expect((await rows('staff_payroll_history')).filter(h=>h.payroll_id===a.payroll_id).sort((x,y)=>Number(x.version)-Number(y.version))).toMatchObject([{version:1,amount:1000,status:'draft'},{version:2,amount:1200,status:'draft'},{version:3,amount:1200,status:'cancelled'}]);
  expect(await readStaffPayrollDraft(prctx(admin),a.payroll_id)).not.toHaveProperty('display_label');
  const audit=(await rows('audit_log')).filter(x=>String(x.entity).startsWith('staff_payroll_'));expect(audit.length).toBeGreaterThan(0);expect(JSON.stringify(audit)).not.toMatch(/staff_member_id|display_label|Fictional Staff Private Label/);
  for(const t of ['staff_payroll_documents','staff_payroll_history']){expect(PRIVACY_REGISTRY[t]?.subject).toBe('staff');expect(isFamilySubject(PRIVACY_REGISTRY[t]!)).toBe(false);expect(PRIVACY_REGISTRY[t]?.appendOnly).toBe(true);}
  expect(await rows('journal_entries')).toEqual([]);expect(await rows('journal_lines')).toEqual([]);
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('owner/admin only on every operation, no teacher backend or caller department override',async()=>{
  const id=await member('marketing'),v=request(facts(id)),a=await createStaffPayroll(pctx(owner),v);
  const roles=['sales','marketing','coordinator','teacher'] as const;
  const denied:Principal[]=[...roles.map(role=>({kind:'user' as const,userId:'u_'+role,role})),{kind:'service',tokenId:'fake',scopes:['billing.recordPayment']}];
  for(const p of denied){
    await rejected(async()=>createStaffPayroll(pctx(p),v),'forbidden');await rejected(async()=>readStaffPayrollDraft(prctx(p),a.payroll_id),'forbidden');
    await rejected(async()=>reviseStaffPayroll(pctx(p),{payroll_id:a.payroll_id,expected_version:1,payroll:v.payroll}),'forbidden');
    await rejected(async()=>cancelStaffPayroll(pctx(p),{payroll_id:a.payroll_id,expected_version:1,reason_code:'correction'}),'forbidden');
  }
  const t=await teacher(),link=await createStaffMember(ctx(admin),{department_code:'teachers',active:true,user_id:null,teacher_id:t,display_label:null});
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(link.id))));
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(ulid()))));
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(id,{department_code:'sales'}))),'validation');
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(id,{category_code:'commissions'}))),'validation');
  const other=await member();await rejected(()=>reviseStaffPayroll(pctx(admin),{payroll_id:a.payroll_id,expected_version:1,payroll:facts(other)}));
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('inclusive period reservations across currencies, distinct staff, cancellation and DB guards',async()=>{
  const id=await member(),a=await create(id);
  await rejected(()=>create(id,{currency:'EGP',period_start:'2026-01-15',period_end:'2026-01-20'}));
  const b=await create(id,{currency:'EGP',period_start:'2026-01-16',period_end:'2026-01-20'});
  await rejected(()=>reviseStaffPayroll(pctx(admin),{payroll_id:b.payroll_id,expected_version:1,payroll:facts(id,{period_start:'2026-01-14',period_end:'2026-01-20'})}));
  const other=await member('marketing');await create(other);
  const before=await snapshot();
  await expect(run('UPDATE staff_payroll_history SET amount=1 WHERE payroll_id=?1',a.payroll_id)).rejects.toThrow(/billing_staff_payroll_immutable/);
  await expect(run('DELETE FROM staff_payroll_history WHERE payroll_id=?1',a.payroll_id)).rejects.toThrow(/billing_staff_payroll_immutable/);
  await expect(run('DELETE FROM staff_payroll_documents WHERE id=?1',a.payroll_id)).rejects.toThrow(/billing_staff_payroll_immutable/);
  await expect(run('INSERT OR REPLACE INTO staff_payroll_documents SELECT * FROM staff_payroll_documents WHERE id=?1',a.payroll_id)).rejects.toThrow(/billing_staff_payroll_conflict/);
  await expect(run('INSERT OR REPLACE INTO staff_payroll_history SELECT * FROM staff_payroll_history WHERE payroll_id=?1',a.payroll_id)).rejects.toThrow(/billing_staff_payroll_conflict/);
  const cols='id,payroll_id,version,status,staff_member_id,staff_member_version,department_code,department_version,counts_as_acquisition_cost,category_code,currency,amount,period_start,period_end,created_at,created_by';
  const raw=(version:number,dept='sales',start='2026-01-16',end='2026-01-20')=>run('INSERT INTO staff_payroll_history('+cols+') SELECT ?2,payroll_id,?3,status,staff_member_id,staff_member_version,?4,department_version,counts_as_acquisition_cost,category_code,currency,amount,?5,?6,created_at,created_by FROM staff_payroll_state WHERE payroll_id=?1',a.payroll_id,ulid(),version,dept,start,end);
  await expect(raw(3)).rejects.toThrow(/billing_staff_payroll_conflict/);
  // كودكس 1: نسخة draft جديدة من غير pay_type (شكل إدخال الوركر القديم) مسموحة فترة الانتقال — بس نسخة وحدة صح؛ تكرار نفس النسخة ممنوع. النافذة 21–31 عشان متتداخلش مع مسودة EGP (كودكس 2: صف NULL جديد بيتعامل بدلالات 0067 وبيمنع التداخل مع أي نوع).
  await raw(2,'marketing','2026-01-21','2026-01-31');
  await expect(raw(2,'marketing','2026-01-01','2026-01-15')).rejects.toThrow(/billing_staff_payroll_conflict/);
  await expect(raw(4)).rejects.toThrow(/billing_staff_payroll_conflict/);
  await cancelStaffPayroll(pctx(admin),{payroll_id:a.payroll_id,expected_version:2,reason_code:'duplicate'});expect(await create(id,{currency:'EGP'})).toMatchObject({version:1});
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('inactive earned pay, deleted identity, config and overlapping-write races, exact concurrent replay',async()=>{
  const inactive=await member('marketing',false,'u_sales');await run("UPDATE users SET active=0 WHERE id='u_sales'");
  const a=await create(inactive);expect(await readStaffPayrollDraft(prctx(admin),a.payroll_id)).toMatchObject({amount:1000});
  await run("UPDATE users SET deleted_at='2026-03-01T00:00:00.000Z' WHERE id='u_sales'");
  await rejected(()=>create(inactive,{period_start:'2026-02-01',period_end:'2026-02-28'}));
  await rejected(()=>reviseStaffPayroll(pctx(admin),{payroll_id:a.payroll_id,expected_version:1,payroll:facts(inactive,{amount:1400})}));
  await cancelStaffPayroll(pctx(admin),{payroll_id:a.payroll_id,expected_version:1,reason_code:'correction'});
  const doomed=await member('marketing',true,'u_sales2'),before=await snapshot();
  const deletion=competingBatch(async()=>{await run("UPDATE users SET deleted_at='2026-03-01T00:00:00.000Z' WHERE id='u_sales2'");});
  await expect(createStaffPayroll(pctx(admin,deletion),request(facts(doomed)))).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(before);
  const id=await member('marketing'),v=request(facts(id));let winner:Awaited<ReturnType<typeof createStaffPayroll>>|undefined;
  const replayDb=competingBatch(async()=>{winner=await createStaffPayroll(pctx(admin),v);});
  const replayed=await createStaffPayroll(pctx(admin,replayDb),v);expect(winner).toBeDefined();expect(replayed).toEqual(winner);
  expect((await rows('staff_payroll_documents')).filter(x=>x.id===winner!.payroll_id)).toHaveLength(1);
  const rev={payroll_id:winner!.payroll_id,expected_version:1,payroll:facts(id,{amount:1200})};
  const revisionDb=competingBatch(async()=>{await reviseStaffPayroll(pctx(admin),rev);});
  await expect(reviseStaffPayroll(pctx(owner,revisionDb),{...rev,payroll:facts(id,{amount:1300})})).rejects.toMatchObject({code:'conflict'});
  expect(await readStaffPayrollDraft(prctx(admin),winner!.payroll_id)).toMatchObject({version:2,amount:1200});
  const another=await member('marketing'),conflictDb=competingBatch(async()=>{await create(another);});
  await expect(createStaffPayroll(pctx(admin,conflictDb),request(facts(another,{currency:'EGP'})))).rejects.toMatchObject({code:'conflict'});
  expect((await rows('staff_payroll_history')).filter(x=>x.staff_member_id===another)).toHaveLength(1);
  const configMember=await member('marketing'),configDb=competingBatch(async()=>{await reviseDepartment(ctx(owner),{code:'marketing',label_ar:'التسويق',expense_category_code:'marketing',counts_as_acquisition_cost:false,active:true,payroll_backend:'staff',expected_version:1});});
  await expect(createStaffPayroll(pctx(admin,configDb),request(facts(configMember)))).rejects.toMatchObject({code:'conflict'});
  expect((await rows('staff_payroll_history')).filter(x=>x.staff_member_id===configMember)).toEqual([]);
  expect(await readStaffPayrollDraft(prctx(admin),winner!.payroll_id)).toMatchObject({department_version:1,counts_as_acquisition_cost:1});
  const fresh=await create(configMember);expect(await readStaffPayrollDraft(prctx(admin),fresh.payroll_id)).toMatchObject({department_version:2,counts_as_acquisition_cost:0});
  expect(await rows('journal_entries')).toEqual([]);expect(await rows('journal_lines')).toEqual([]);
},120000);

it.sequential('staff payroll moved to payroll.* scope (coordinator relay 3:21 PM, decisions 2+4): billing scope alone forbidden; list filters month/department and labels members', async () => {
  const id=await member(),v=request(facts(id));
  await rejected(()=>createStaffPayroll(ctx(admin),v),'forbidden');
  const a=await createStaffPayroll(pctx(admin),v);
  await rejected(()=>readStaffPayrollDraft(ctx(admin),a.payroll_id),'forbidden');
  expect(await readStaffPayrollDraft(prctx(owner),a.payroll_id)).toMatchObject({payroll_id:a.payroll_id,status:'draft',version:1});
  const monthList=await listStaffPayroll(prctx(admin),{month:'2026-01'});
  expect(monthList.payrolls.map(p=>p.payroll_id)).toContain(a.payroll_id);
  expect(monthList.payrolls.find(p=>p.payroll_id===a.payroll_id)?.member_label).toBe(name);
  expect((await listStaffPayroll(prctx(admin),{month:'2026-02'})).payrolls).toEqual([]);
  expect((await listStaffPayroll(prctx(admin),{department:'sales'})).payrolls.map(p=>p.payroll_id)).not.toContain(a.payroll_id);
  expect((await listStaffPayroll(prctx(admin),{department:'marketing'})).payrolls.map(p=>p.payroll_id)).toContain(a.payroll_id);
  await rejected(()=>listStaffPayroll(ctx(admin),{month:'2026-01'}),'forbidden');
  const id2=await member(),b=await createStaffPayroll(pctx(admin),request(facts(id2)));
  const page=await listStaffPayroll(prctx(admin),{month:'2026-01',limit:1});
  expect(page.payrolls).toHaveLength(1);
  expect(page.next_cursor).toBe(page.payrolls[0]!.payroll_id);
  expect((await listStaffPayroll(prctx(admin),{month:'2026-01',cursor:page.next_cursor!})).payrolls.map(p=>p.payroll_id)).not.toContain(b.payroll_id);
});

it.sequential('0131 (Gemini review, coordinator relay 3:39 PM): mapping-seeded types, overlap on sessions/fixed_salary, bonus/commission exact-dup, NULL rejected, category mismatch rejected', async () => {
  const id=await member();
  for(const bad of ['','monthly','FIXED_SALARY',null,1])
    await rejected(()=>createStaffPayroll(pctx(admin),request({...facts(id),pay_type:bad as string})),'validation');
  // مفيش ربط للنوع على القسم → تعارض (fail closed): sessions مش متزرع لـmarketing.
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'sessions'}))));
  // ازرع ربط sessions وbonus لـmarketing (مسار الصيانة م230/م231 — هنا SQL مباشر بـowner حقيقي).
  for(const t of ['sessions','bonus'])
    await run("INSERT INTO staff_pay_categories(department_code,pay_type,category_code,version,created_at,created_by,updated_at,updated_by) VALUES('marketing',?1,'marketing',1,'2026-01-02T00:00:00.000Z','user:u_owner','2026-01-02T00:00:00.000Z','user:u_owner')",t);
  const a=await createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'sessions'})));
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'sessions',period_start:'2026-01-10',period_end:'2026-01-20'}))));
  // bonus: أكتر من واحد مسموح، والتكرار الدقيق (نفس الفترة والمبلغ) ممنوع.
  const b1=await createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'bonus',amount:500})));
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'bonus',amount:500}))));
  const b2=await createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'bonus',amount:700})));
  // كودكس 1 + دوت (رِلي المنسق 4:11:23 م): المرجع لازم مصدر حقيقي (دفعة أو فاتورة) بنفس العملة — مش نص حر. نفس المبلغ من مصدرين حقيقيين مختلفين مسموح، نفس المصدر ممنوع حتى بمبلغ مختلف، والعملة جزء من التحقق.
  await active('invoice');
  await run("UPDATE users SET active=1,deleted_at=NULL WHERE id='u_sales'");
  const fam=(await createCard('+12025550210')).family.id;
  const src1=(await invoice(fam,'USD')).id,src2=(await invoice(fam,'USD',true,'2026-03-01','2026-04-01')).id,egp=(await invoice(fam,'EGP',true,'2026-05-01','2026-06-01')).id;
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'bonus',amount:500,source_ref:'payment_A'}))));
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'bonus',amount:500,source_ref:egp}))));
  const b3=await createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'bonus',amount:500,source_ref:src1})));
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'bonus',amount:500,source_ref:src1}))));
  await rejected(()=>createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'bonus',amount:900,source_ref:src1}))));
  await createStaffPayroll(pctx(admin),request(facts(id,{pay_type:'bonus',amount:500,source_ref:src2})));
  // التحقق من الترايجر نفسه (إدخال SQL مباشر): مرجع وهمي مرفوض حتى لو عدّى الخدمة.
  const docR='01M8Y9999999999999999999ZR',histR='01M8Y9999999999999999999ZQ',m3=await stmt("SELECT version AS smv FROM staff_members WHERE id=?1",id).first<{smv:number}>();
  await run("INSERT INTO staff_payroll_documents(id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,'2026-01-20T10:00:00.000Z','user:u_owner')",docR,'c'.repeat(64));
  await expect(run("INSERT INTO staff_payroll_history(id,payroll_id,version,status,staff_member_id,staff_member_version,department_code,department_version,counts_as_acquisition_cost,category_code,pay_type,currency,amount,period_start,period_end,source_ref,created_at,created_by) VALUES(?1,?2,1,'draft',?3,?4,'marketing',1,1,'marketing','bonus','USD',100,'2026-01-01','2026-01-15','payment_fake','2026-01-20T10:00:00.000Z','user:u_owner')",histR,docR,id,m3!.smv)).rejects.toThrow(/billing_staff_payroll_conflict/);
  expect(b3.payroll_id).toBeDefined();
  expect(new Set([a.payroll_id,b1.payroll_id,b2.payroll_id]).size).toBe(3);
  expect(await readStaffPayrollDraft(prctx(admin),a.payroll_id)).toMatchObject({pay_type:'sessions',category_code:'marketing'});
  // تصنيف مختلف عن الربط مرفوض من الترايجر نفسه (إدخال SQL مباشر، مش الخدمة): marketing+fixed_salary لازم category 'marketing' مش 'admin_pay'.
  const id2=await member(),doc='01M8Y9999999999999999999ZZ',hist='01M8Y9999999999999999999ZY',now='2026-01-20T10:00:00.000Z';
  await run("INSERT INTO staff_payroll_documents(id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,'user:u_owner')",doc,'a'.repeat(64),now);
  const m2=await stmt("SELECT version AS smv FROM staff_members WHERE id=?1",id2).first();
  await expect(run("INSERT INTO staff_payroll_history(id,payroll_id,version,status,staff_member_id,staff_member_version,department_code,department_version,counts_as_acquisition_cost,category_code,pay_type,currency,amount,period_start,period_end,created_at,created_by) VALUES(?1,?2,1,'draft',?3,?4,'marketing',1,1,'admin_pay','fixed_salary','USD',100,'2026-01-01','2026-01-15',?5,'user:u_owner')",hist,doc,id2,(m2 as {smv:number}).smv,now)).rejects.toThrow(/billing_staff_payroll_conflict/);
  // كودكس 1: مسودة NULL قديمة الطراز (الوركر القديم) مسموحة فترة الانتقال، لكن اعتمادها/إبطالها ممنوع من غير pay_type.
  const doc3='01M8Y9999999999999999999ZX',hist3='01M8Y9999999999999999999ZW';
  await run("INSERT INTO staff_payroll_documents(id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,'user:u_owner')",doc3,'b'.repeat(64),now);
  await run("INSERT INTO staff_payroll_history(id,payroll_id,version,status,staff_member_id,staff_member_version,department_code,department_version,counts_as_acquisition_cost,category_code,currency,amount,period_start,period_end,created_at,created_by) VALUES(?1,?2,1,'draft',?3,?4,'marketing',1,1,'marketing','USD',100,'2026-01-01','2026-01-15',?5,'user:u_owner')",hist3,doc3,id2,(m2 as {smv:number}).smv,now);
  await expect(run("INSERT INTO staff_payroll_history(id,payroll_id,version,status,staff_member_id,staff_member_version,department_code,department_version,counts_as_acquisition_cost,category_code,currency,amount,period_start,period_end,created_at,created_by) VALUES(?1,?2,2,'confirmed',?3,?4,'marketing',1,1,'marketing','USD',100,'2026-01-01','2026-01-15',?5,'user:u_owner')",ulid(),doc3,id2,(m2 as {smv:number}).smv,now)).rejects.toThrow(/billing_staff_payroll_conflict/);
});

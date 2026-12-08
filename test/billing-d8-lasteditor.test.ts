// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional fixtures; modelled, not D1, owner unconfirmed. Credit notes have no revise operation (0037:11–18,27–35).
import { beforeAll,it,expect } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { env,ctx,admin,owner,jan,resetFamilies,active,invoice,teacher,ulid,stmt,run,snapshot,rows } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { createCreditNote,confirmCreditNote } from '../src/modules/billing/credit-notes';
import { createPayroll,revisePayroll } from '../src/modules/billing/payroll';
import { confirmPayroll } from '../src/modules/billing/payroll-ledger';
import { correctionKey } from '../src/modules/billing/correction-common';
const timeout=120000,at=jan.toISOString(),message='المنشئ لا يعتمد بنفسه',key=()=>crypto.randomUUID();
const c=(p:Principal)=>ctx(p,env.DB,jan);
const actor=(p:Principal)=>{if(p.kind!=='user')throw Error('fictional human required');return 'user:'+p.userId;};
async function person(role:'admin'|'owner'):Promise<Principal>{
 const id=ulid();await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES(?1,'Fake D8 user',?1,'x',?2,1,?3,?3)",id,role,at);return {kind:'user',userId:id,role};
}
const owners=()=>stmt("SELECT COUNT(*) AS n FROM users WHERE role='owner' AND active=1 AND deleted_at IS NULL").first<{n:number}>();
// ٨ ديسمبر ٢٠٢٦: الـseed المشترك (families-harness.ts:12) بقى فيه مالكين اتنين (u_owner و u_owner2)،
// فالتوقّع {n:1} كان قديم والسيناريو «مالك وحيد» مكانش بيتختبر خالص. بنعطّل u_owner2 هنا بس —
// الـseed المشترك مايتلمسش — فالتوقّعات الأربعة تفضل زي ما هي والفرع الصح هو اللي بيتنفّذ.
beforeAll(async()=>{await resetFamilies();await run("UPDATE users SET active=0 WHERE id='u_owner2'");await active('invoice','credit_note','payroll_accrual');},timeout);
async function refused(action:()=>Promise<unknown>){
 const before=await snapshot();await expect(action()).rejects.toMatchObject({code:'forbidden',message});expect(await snapshot()).toEqual(before);
}
async function noteInput(phone:string){
 const f=(await createCard(phone)).family.id,i=(await invoice(f)).id;return {invoice_id:i,amount:100,currency:'USD',reason_code:'correction',idempotency_key:key()};
}
async function splitNote(phone:string,a:Principal,b:Principal){
 // No supported revision: model differing creator / latest draft author without disabling any trigger.
 const v=await noteInput(phone),id=ulid(),historyId=ulid();
 await env.DB.batch([
 stmt('INSERT INTO credit_notes(id,invoice_id,amount,currency,reason_code,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)',id,v.invoice_id,v.amount,v.currency,v.reason_code,await correctionKey('credit_note',v.idempotency_key),at,actor(a)),
 stmt("INSERT INTO credit_note_history(id,note_id,version,status,debt_reduction,credit_amount,journal_id,created_at,created_by) VALUES(?1,?2,1,'draft',0,0,NULL,?3,?4)",historyId,id,at,actor(b))]);
 expect(await stmt('SELECT created_by FROM credit_notes WHERE id=?1',id).first()).toEqual({created_by:actor(a)});
 expect(await stmt('SELECT status,version,created_by FROM credit_note_history WHERE note_id=?1',id).first()).toEqual({status:'draft',version:1,created_by:actor(b)});return id;
}
async function revisedPayroll(a:Principal,b:Principal){
 const payroll={category_code:'teacher_pay',currency:'USD',amount:1000,period_start:'2026-01-01',period_end:'2026-01-14',teacher_id:await teacher()};
 const r=await createPayroll(c(a),{payroll,idempotency_key:key()}),id=r.payroll_id;
 expect(await revisePayroll(c(b),{payroll_id:id,expected_version:1,payroll:{...payroll,amount:1200}})).toEqual({payroll_id:id,version:2});
 expect(await stmt('SELECT created_by FROM payroll_documents WHERE id=?1',id).first()).toEqual({created_by:actor(a)});
 expect(await stmt('SELECT version,created_by,amount,status FROM payroll_state WHERE payroll_id=?1',id).first()).toEqual({version:2,created_by:actor(b),amount:1200,status:'draft'});
 return {payroll_id:id,expected_version:2,deferral_reason:null};
}
const posted=async(type:string,id:string)=>stmt("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type=?1 AND source_id=?2 AND status='posted'",type,id).first();
it.sequential('D8 credit note: different draft author cannot confirm; original creator cannot confirm either (modelled history, no revise API)',async()=>{
 const b=await person('admin'),id=await splitNote('+12025550160',admin,b);
 await refused(()=>confirmCreditNote(c(b),id));await refused(()=>confirmCreditNote(c(admin),id));
 expect(await confirmCreditNote(c(owner),id)).toMatchObject({credit_note_id:id,journal_id:expect.any(String)});expect(await posted('credit_note',id)).toEqual({n:1});
 const n=await createCreditNote(c(admin),await noteInput('+12025550161'));
 await expect(run("UPDATE credit_note_history SET created_by=?2 WHERE note_id=?1",n.credit_note_id,actor(b))).rejects.toThrow(/billing_credit_immutable/);
},timeout);
it.sequential('D8 payroll: admin A creates, admin B revises, neither may confirm; independent owner confirms',async()=>{
 const b=await person('admin'),input=await revisedPayroll(admin,b);
 await refused(()=>confirmPayroll(c(b),input));await refused(()=>confirmPayroll(c(admin),input));
 expect(await confirmPayroll(c(owner),input)).toMatchObject({version:3,journal_id:expect.any(String)});expect(await posted('payroll_accrual',input.payroll_id)).toEqual({n:1});
},timeout);
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('D8 payroll: independent third admin confirms the revised amount; neither draft author can post it',async()=>{
 const b=await person('admin'),independent=await person('admin'),input=await revisedPayroll(admin,b),id=input.payroll_id;
 expect(await posted('payroll_accrual',id)).toEqual({n:0});
 await refused(()=>confirmPayroll(c(b),input));await refused(()=>confirmPayroll(c(admin),input));
 expect(await stmt('SELECT version,status,amount,created_by FROM payroll_state WHERE payroll_id=?1',id).first()).toEqual({version:2,status:'draft',amount:1200,created_by:actor(b)});
 expect(await posted('payroll_accrual',id)).toEqual({n:0});
 const r=await confirmPayroll(c(independent),input);
 expect(r).toMatchObject({payroll_id:id,version:3,journal_id:expect.any(String)});
 const h=await stmt('SELECT id,version,status,amount,created_by FROM payroll_state WHERE payroll_id=?1',id).first<{id:string;version:number;status:string;amount:number;created_by:string}>();
 expect(h).toMatchObject({version:3,status:'confirmed',amount:1200,created_by:actor(independent)});
 expect(await posted('payroll_accrual',id)).toEqual({n:1});
 expect((await stmt('SELECT debit,credit FROM journal_lines WHERE entry_id=?1 ORDER BY debit DESC',r.journal_id).all()).results).toEqual([{debit:1200,credit:0},{debit:0,credit:1200}]);
 const audit=(await stmt("SELECT actor,after_json FROM audit_log WHERE entity='payroll_history' AND entity_id=?1 AND action='confirmed'",h!.id).all<{actor:string;after_json:string}>()).results;
 expect(audit).toHaveLength(1);expect(audit[0]!.actor).toBe(actor(independent));
 const details=JSON.parse(audit[0]!.after_json);expect(details).toMatchObject({amount:1200,version:3,status:'confirmed'});expect(details).not.toHaveProperty('confirmation_exception');
 const stable=await snapshot();expect(await confirmPayroll(c(independent),input)).toEqual(r);expect(await snapshot()).toEqual(stable);
},timeout);
async function exception(entity:string,id:string){
 const h=await stmt('SELECT id FROM '+entity+' WHERE '+(entity==='credit_note_history'?'note_id':'payroll_id')+"=?1 AND status='confirmed'",id).first<{id:string}>();
 expect(h).not.toBeNull();const audits=(await rows('audit_log')).filter(a=>a.entity===entity&&a.entity_id===h!.id&&a.action==='confirmed');
 expect(audits).toHaveLength(1);expect(JSON.parse(String(audits[0]!.after_json))).toMatchObject({confirmation_exception:'sole owner exception'});
}
// قرار المنسق 4:17:01 م (بتفويض أحمد): استثناء المالك الوحيد في اعتماد المرتبات بس — إشعار الدائن فلوس راجعة لولي أمر ولازم maker-checker.
it.sequential('D8 credit note: sole active owner cannot self-confirm; independent admin confirms',async()=>{
 expect(await owners()).toEqual({n:1});
 const b=await person('admin'),id=await splitNote('+12025550162',admin,owner);
 await refused(()=>confirmCreditNote(c(owner),id));
 expect(await confirmCreditNote(c(b),id)).toMatchObject({credit_note_id:id,journal_id:expect.any(String)});
 expect(await posted('credit_note',id)).toEqual({n:1});
},timeout);
it.sequential('D8 payroll: sole active owner exception works; audit records exception',async()=>{
 expect(await owners()).toEqual({n:1});
 const p=await revisedPayroll(admin,owner);
 await confirmPayroll(c(owner),p);
 await exception('payroll_history',p.payroll_id);
 expect(await posted('payroll_accrual',p.payroll_id)).toEqual({n:1});
},timeout);
it.sequential('D8 credit note: two active owners, creator and draft author cannot self-confirm',async()=>{
 const b=await person('owner');expect(await owners()).toEqual({n:2});
 try{
  const id=await splitNote('+12025550163',owner,b);
  await refused(()=>confirmCreditNote(c(owner),id));await refused(()=>confirmCreditNote(c(b),id));
  await confirmCreditNote(c(admin),id);expect(await posted('credit_note',id)).toEqual({n:1});
 }finally{await run('UPDATE users SET active=0 WHERE id=?1',b.kind==='user'?b.userId:'');}
},timeout);
it.sequential('D8 payroll: two active owners, creator and latest editor cannot self-confirm',async()=>{
 const b=await person('owner');expect(await owners()).toEqual({n:2});
 try{
  const p=await revisedPayroll(owner,b);await refused(()=>confirmPayroll(c(owner),p));await refused(()=>confirmPayroll(c(b),p));
  await confirmPayroll(c(admin),p);expect(await posted('payroll_accrual',p.payroll_id)).toEqual({n:1});
 }finally{await run('UPDATE users SET active=0 WHERE id=?1',b.kind==='user'?b.userId:'');}
},timeout);

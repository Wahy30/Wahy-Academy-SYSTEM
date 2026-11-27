// Local fictional fixtures for 011 Q18-Q22 / FQ01-FQ04. Import explicitly from a
// disposable Vitest reviewer test; no top-level writes, no remote DB or cleanup.
// Base e7cd767a; FQ routes exist on 6ffdd116, not on the base. Copy/cherry-pick
// only this helper to the approved local finance checkout. No implementation
// approval or test execution claimed; technical decision, owner unconfirmed.
import { env } from 'cloudflare:test';
import type { Principal } from '../../src/contracts/api';
import type { Currency } from '../../src/contracts/types';
import { MODULES } from '../../src/worker/modules';
import { runJobBatch } from '../../src/worker/jobs';
import { createInvoiceDraft } from '../../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../../src/modules/billing/invoice-lifecycle';
import { record } from '../../src/modules/billing/service';
import { createRequest,decide } from '../../src/modules/billing/requests';
import { createCreditNote } from '../../src/modules/billing/credit-notes';
import { createPayroll } from '../../src/modules/billing/payroll';
import { confirmPayroll,voidPayroll,recordPayrollPayment } from '../../src/modules/billing/payroll-ledger';
import { ulid } from '../../src/shared/ulid';
import { cairoToday } from '../../src/shared/time';
import { active,admin,ctx,run,stmt,mar } from './accounting-review-2';
import { createCard,frt,req } from './families-harness';

type FixtureScope={F1?:string;F2?:string;T1?:string;T2?:string};
const at=mar.toISOString(),sales:Principal={kind:'user',userId:'u_sales',role:'sales'},sales2:Principal={kind:'user',userId:'u_sales2',role:'sales'};
const reasonNote='Fictional PQ011 rejection note +12025550199';
const failure=(stage:string):never=>{throw Error('privacy query seed blocked: '+stage);};
function localOnly(){if(env.APP_ENV!=='local')failure('local Vitest binding required');}
async function preflight(){
 localOnly();
 for(const [id,role] of [['u_owner','owner'],['u_admin','admin'],['u_sales','sales'],['u_sales2','sales'],['u_marketing','marketing'],['u_coordinator','coordinator'],['u_teacher','teacher'],['u_teacher2','teacher']]){
  if(!await stmt('SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL',id,role).first())failure('initialize fictional staff using existing resetFamilies on fresh storage first');
 }
 // Require an empty financial dataset; never delete rows or disable constraints.
 for(const table of ['invoices','payments','payment_requests','invoice_drafts','credit_notes','payroll_documents']){
  if(await stmt('SELECT 1 FROM '+table+' LIMIT 1').first())failure('expected fresh financial fixtures: '+table);
 }
 const previewMonth=cairoToday(new Date()).slice(0,7);
 if(await stmt("SELECT 1 FROM ledger_effective_period_locks WHERE period IN ('2026-01','2026-02','2026-03',?1) LIMIT 1",previewMonth).first())failure('fixture or preview posting period locked');
 if(!await stmt("SELECT 1 FROM payment_rejection_reasons WHERE code='other' AND active=1 AND requires_note=1 AND deleted_at IS NULL").first())failure('expected migrated other rejection reason');
}
async function family(existing:string|undefined,assignee_id:string,phone:string){
 const id=existing??(await createCard(phone,{assignee_id,parent_name:'Fictional PQ011 family '+assignee_id})).family.id;
 if(!await stmt('SELECT 1 FROM families WHERE id=?1 AND assignee_id=?2 AND merged_into_id IS NULL AND anonymized_at IS NULL AND deleted_at IS NULL',id,assignee_id).first())failure('family assignment/live state');
 return id;
}
async function teacher(existing:string|undefined,userId:string){
 const row=await stmt('SELECT id FROM teachers WHERE user_id=?1 AND active=1 AND deleted_at IS NULL',userId).first<{id:string}>();
 const id=existing??row?.id??ulid();
 if(!existing&&!row)await run("INSERT INTO teachers(id,user_id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,?2,?3,'female',600,?4,?4)",id,userId,'Fictional PQ011 '+userId,at);
 if(!await stmt('SELECT 1 FROM teachers WHERE id=?1 AND user_id=?2 AND active=1 AND deleted_at IS NULL',id,userId).first())failure('active linked teacher required');
 return id;
}
const c=(p:Principal=admin)=>ctx(p,env.DB,mar);
async function managed(family_id:string,teacher_id:string,currency:Currency,period_start:string,period_end:string){
 const child=ulid(),sub=ulid(),discount={mode:'amount',value:0},total=1000;
 await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fictional PQ011 child',?3,?3)",child,family_id,at);
 await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',?5,?6,?7,'Africa/Cairo',?8,?8)",sub,child,family_id,teacher_id,total,currency,period_start,at);
 const draft={family_id,period_start,period_end,due_date:period_start,currency,discount,lines:[{subscription_id:sub,currency,amount:total,discount}]};
 const {draft_id}=await createInvoiceDraft(c(),draft),{invoice_id}=await confirmInvoiceDraft(c(),{draft_id});
 return {family_id,teacher_id,child,sub,currency,total,draft_id,invoice_id};
}
type Invoice=Awaited<ReturnType<typeof managed>>;
const payment=(i:Invoice,amount:number)=>({family_id:i.family_id,amount,currency:i.currency,paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i.invoice_id,amount}]});
async function payroll(teacher_id:string,currency:Currency,period_start:string,period_end:string,status:'draft'|'confirmed'|'voided'){
 const {payroll_id}=await createPayroll(c(),{payroll:{teacher_id,category_code:'teacher_pay',currency,amount:1000,period_start,period_end},idempotency_key:crypto.randomUUID()});
 if(status!=='draft')await confirmPayroll(c(),{payroll_id,expected_version:1,deferral_reason:null});
 if(status==='voided')await voidPayroll(c(),{payroll_id,expected_version:2,reason_code:'correction'});
 return payroll_id;
}
async function postImport(path:string,body:Record<string,unknown>,expected:number){
 const r=await req('POST',path,'admin',body);
 if(r.status!==expected)failure('import setup HTTP '+r.status+' '+expected);
 return r.json as {id:string;job_id:string};
}
async function importFixture(){
 const {id:I1}=await postImport('/imports',{},201),path='/imports/'+I1;
 // Real staged server rows via existing import routes/jobs, plus deterministic
 // synthetic client rejection rows to exercise all report kinds/pagination.
 const stage=async(kind:string,cells:Record<string,unknown>)=>{
  const r=await postImport(path+'/'+kind,{row_number:1,cells},202);
  if(await runJobBatch(env,frt,r.job_id)!=='done')failure('import job '+kind);
  return r.id;
 };
 const teacherRow=await stage('teachers',{name:'Fictional PQ011 imported teacher',gender:'female',max_weekly_minutes:60});
 const familyRow=await stage('families',{phone:'+12025550193',parent_name:'Fictional PQ011 imported family',source_key:'other',assignee_id:'u_sales',next_step:'Fictional PQ011 import text marker',next_step_at:new Date(Date.now()+86400000).toISOString()});
 const childRow=await stage('children',{family_row_number:1,name:'Fictional PQ011 imported child',birth_year:2018});
 for(const [table,id] of [['import_teacher_rows',teacherRow],['import_family_rows',familyRow],['import_child_rows',childRow]]){
  const result=await stmt('SELECT status FROM '+table+' WHERE id=?1',id).first<{status:string}>();
  if(result?.status!=='succeeded')failure('expected successful import '+table);
 }
 const rejected=[...Array.from({length:101},(_,i)=>({kind:'families',row:i+2})),{kind:'teachers',row:2},{kind:'children',row:2},{kind:'subscriptions',row:1},{kind:'subscriptions',row:2}];
 // DDL-valid fixture rows, same columns as rejectImportRow; no raw cells or
 // trigger bypass. Session stays open (report supports open sessions).
 for(let offset=0;offset<rejected.length;offset+=20)await env.DB.batch(rejected.slice(offset,offset+20).map(({kind,row})=>stmt("INSERT INTO import_rejections(id,import_id,kind,row_number,reason_key,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,'client_invalid',?5,'user:u_admin',?5)",ulid(),I1,kind,row,at)));
 return {I1,teacherRow,familyRow,childRow,expectedTotal:3+rejected.length};
}
const q=(o:Record<string,string>)=>'?'+new URLSearchParams(o).toString();
const hasGet=(path:string)=>MODULES.some(m=>m.def.routes.some(r=>r.method==='GET'&&r.path===path));
/**
 * Reviewer setup, once per fresh isolated test DB:
 * await resetFamilies(); // existing helper, before any fixtures only
 * const seed=await seedPrivacyQueryFixtures(); // or pass existing F1/F2/T1/T2
 * const controls=await verifyPrivacyQuerySeed(seed); // readiness, not review PASS
 * Then run the four-role GET matrix from the docs with these identifiers and
 * real next_cursor values; never print response tokens or full bodies.
 * Do not resetFamilies after this seed; rely on per-test isolated storage.
 */
export async function seedPrivacyQueryFixtures(existing:FixtureScope={}){
 await preflight();
 const F1=await family(existing.F1,'u_sales','+12025550194'),F2=await family(existing.F2,'u_sales2','+12025550195');
 const T1=await teacher(existing.T1,'u_teacher'),T2=await teacher(existing.T2,'u_teacher2');
 if(F1===F2||T1===T2)failure('distinct scope controls required');
 // Enable seeded catalog sources through actual service, not direct settings
 // overrides. No spending, provider calls, or real payment transfers.
 await active('invoice','payment','credit_note','journal_reversal','payroll_accrual','payroll_payment');
 const inv1=await managed(F1,T1,'USD','2026-01-01','2026-02-01'),inv2=await managed(F1,T1,'USD','2026-02-01','2026-03-01'),inv3=await managed(F2,T2,'EGP','2026-02-01','2026-03-01');
 // INV1 stays pristine for both correction preview controls. INV2/INV3 have
 // bounded partial receipts; request confirmation creates a real receipt once.
 const p1=await record(c(),payment(inv2,100)),p2=await record(c(),payment(inv2,120)),p3=await record(c(),payment(inv3,100));
 const pending1=await createRequest(c(sales),payment(inv2,110)),pending2=await createRequest(c(sales),payment(inv2,130));
 const pendingForeignFamily=await createRequest(c(sales),payment(inv3,140)),foreignCreator=await createRequest(c(sales2),payment(inv2,150));
 const confirmed=await createRequest(c(sales),payment(inv2,100)),rejected=await createRequest(c(sales),payment(inv2,100));
 const done=await decide(c(),confirmed.request_id,{decision:'confirm'});
 await decide(c(),rejected.request_id,{decision:'reject',reason_code:'other',reason_note:reasonNote});
 if(!done.confirmed_payment_id)failure('confirmed request receipt missing');
 // Draft credit note on INV2 only. No correction commit on INV1.
 const note=await createCreditNote(c(),{invoice_id:inv2.invoice_id,amount:100,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});
 const ownConfirmed=await payroll(T1,'USD','2026-01-01','2026-01-15','confirmed');
 await recordPayrollPayment(c(),{payroll_id:ownConfirmed,amount:250,currency:'USD',payment_date:'2026-02-01',idempotency_key:crypto.randomUUID()});
 const ownVoided=await payroll(T1,'USD','2026-01-16','2026-01-31','voided'),ownDraft=await payroll(T1,'USD','2026-02-01','2026-02-15','draft');
 const otherConfirmed=await payroll(T2,'EGP','2026-01-01','2026-01-15','confirmed'),otherSecond=await payroll(T2,'EGP','2026-01-16','2026-01-31','confirmed');
 const imported=await importFixture();
 const INV1=inv1.invoice_id,DRAFT1=inv1.draft_id,preview='/billing/correction-invoices/'+INV1+'/preview';
 return {F1,F2,T1,T2,INV1,DRAFT1,I1:imported.I1,VALID_MINOR_AMOUNT:100,APPROVED_FIXTURE_REASON:'correction',
  invoices:[inv1,inv2,inv3],paymentIds:[p1.payment_id,p2.payment_id,p3.payment_id,done.confirmed_payment_id],
  requests:{pending1:pending1.request_id,pending2:pending2.request_id,pendingForeignFamily:pendingForeignFamily.request_id,foreignCreator:foreignCreator.request_id,confirmed:confirmed.request_id,rejected:rejected.request_id},
  payroll:{ownConfirmed,ownVoided,ownDraft,otherConfirmed,otherSecond},creditNoteId:note.credit_note_id,imported,reasonNote,
  paths:{Q18:'/billing/invoices'+q({family_id:F1,limit:'1'}),Q19:'/billing/payments'+q({family_id:F1,limit:'1'}),Q20:'/billing/payment-requests'+q({family_id:F1,status:'pending',limit:'1'}),Q21:'/billing/payment-requests/mine?status=pending&limit=1',Q22:'/imports/'+imported.I1+'/report?after_kind=families&after_row=1',
   FQ01:'/billing/payroll?limit=1',FQ02:'/billing/payroll/mine?limit=1',FQ03:'/billing/correction-invoices?limit=1',FQ04Credit:preview+q({operation:'credit',amount:'100',currency:'USD',reason_code:'correction'}),FQ04Void:preview+q({operation:'void',draft_id:DRAFT1,amount:String(inv1.total),currency:'USD',reason_code:'correction'}),
   FQ04DraftNote:'/billing/correction-invoices/'+inv2.invoice_id+'/preview'+q({operation:'credit',amount:'100',currency:'USD',reason_code:'correction',credit_note_id:note.credit_note_id})}};
}
type Seed=Awaited<ReturnType<typeof seedPrivacyQueryFixtures>>;
/** Optional readiness checks: no review verdict or token/payload logging. */
export async function verifyPrivacyQuerySeed(seed:Seed){
 localOnly();
 const ready:Record<string,'ready'|'not_registered'|'blocked'>={};
 for(const id of ['Q18','Q19','Q20','Q21'] as const){
  const r=await req('GET',seed.paths[id],id==='Q21'?'sales':'admin');
  if(r.status!==200||r.json?.rows?.length!==1||typeof r.json?.next_cursor!=='string')failure(id+' nonempty paginated positive control');
  ready[id]='ready';
 }
 const report=await req('GET','/imports/'+seed.I1+'/report','admin');
 const tail=await req('GET',seed.paths.Q22,'admin');
 if(report.status!==200||report.json.total!==seed.imported.expectedTotal||report.json.rows.length!==100||!report.json.next||tail.status!==200||!tail.json.rows.length)failure('Q22 nonempty paginated report');
 ready.Q22='ready';
 for(const [id,route,role] of [['FQ01','/billing/payroll','admin'],['FQ02','/billing/payroll/mine','teacher'],['FQ03','/billing/correction-invoices','admin']] as const){
  if(!hasGet(route)){ready[id]='not_registered';continue;}
  const r=await req('GET',seed.paths[id],role);
  if(r.status!==200||r.json?.rows?.length!==1||typeof r.json?.next_cursor!=='string')failure(id+' nonempty paginated positive control');
  ready[id]='ready';
 }
 if(!hasGet('/billing/correction-invoices/:id/preview'))ready.FQ04='not_registered';
 else if(!env.TOTP_ENC_KEY)ready.FQ04='blocked';
 else{
  // Existing Vitest configuration provides an ephemeral signing key. Check
  // successful eligible previews only; never return or log preview_token.
  for(const path of [seed.paths.FQ04Credit,seed.paths.FQ04Void,seed.paths.FQ04DraftNote]){
   const r=await req('GET',path,'admin');
   if(r.status!==200||typeof r.json?.preview_token!=='string'||!r.json?.lines?.length)failure('FQ04 eligible preview control HTTP '+r.status);
  }
  ready.FQ04='ready';
 }
 return ready;
}

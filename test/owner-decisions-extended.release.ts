// Release gate: proposal by the engineer and ChatGPT, unconfirmed by the owner.
// Evidence: relayed reviewer run, not independently verified by the engineer; modelled, not D1. New probes have not been run here.
// Expected RED at base f9ec0494: OD-01..08. These are open proposals, not proof of defects; no it.fails/skip.
// OD-04 uses an extreme representable amount as a probe, not a chosen business cap. OD-05 checks unknown map IDs, not a family-ID requirement.
// OD-06 covers the service-only journal detail cap (conflict maps to 409); OD-07 covers direct storage, not ordinary booking.
// Fictional data only. Keep the existing accounting gate untouched.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,ctx,admin,owner,active,invoice,stmt,run,rows,jan,mar,ulid,teacher,snapshot } from './support/accounting-review-2';
import { cardInput,createCard,req } from './support/families-harness';
import { addDays,CAIRO_TZ,localDate,weekdayOf,zonedToUtc } from '../src/shared/time';
import { ApiError,API_ERROR_STATUS } from '../src/contracts/api';
import { createExpense } from '../src/modules/billing/expenses';
import { confirmExpense,voidExpense } from '../src/modules/billing/expense-ledger';
import { readLedgerJournal } from '../src/modules/billing/ledger-reports';
import { createCreditNote,confirmCreditNote,readCreditNote } from '../src/modules/billing/credit-notes';
import { createPayroll,readPayrollDraft } from '../src/modules/billing/payroll';
import { confirmPayroll } from '../src/modules/billing/payroll-ledger';
const timeout=120000,at=jan.toISOString(),day='2026-01-14',key=()=>crypto.randomUUID(),proposal='PROPOSAL / OPEN (owner decision), modelled, not D1';
const c=()=>ctx(admin,env.DB,jan),o=()=>ctx(owner,env.DB,jan);
const D1=addDays(localDate(new Date()),2),futureAt=(time:string,date=D1)=>zonedToUtc(date,time,CAIRO_TZ).toISOString();
const dbrow=(table:string,id:string)=>stmt('SELECT * FROM '+table+' WHERE id=?1',id).first();
const counts=async(tables:string[])=>Promise.all(tables.map(t=>stmt('SELECT COUNT(*) AS n FROM '+t).first()));
beforeAll(async()=>{
 await resetFamilies();
 await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter(l=>!l.startsWith('--')).join('\n')).run();
 await active('invoice','credit_note','expense','journal_reversal','payroll_accrual');
},timeout);
async function familyChild(phone:string){
 const f=(await createCard(phone,{timezone:'America/New_York'})).family.id,r=await req('POST','/families/'+f+'/children','admin',{name:'Fake Child'});
 expect(r.status).toBe(201);const child=r.json.children[0];expect(child.id).toBeTruthy();return {f,child:stringId(child.id)};
}
function stringId(v:unknown){if(typeof v!=='string'||!v)throw Error('missing fictional id');return v;}
async function bookedTeacher(user_id:string){
 // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
 // Distinct linked teachers in OD-01 and OD-07 must not collide with the manual name guard.
 const r=await req('POST','/teachers','admin',{name:'Fake Teacher '+user_id,gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,user_id});
 expect(r.status).toBe(201);const id=stringId(r.json.teacher.id);
 for(let weekday=0;weekday<7;weekday++)expect((await req('POST','/teachers/'+id+'/availability','admin',{weekday,start_local:'16:00',end_local:'23:00'})).status).toBe(201);
 return id;
}
async function subscribe(child_id:string,teacher_id:string,time:string){
 const r=await req('POST','/subscriptions','admin',{child_id,teacher_id,package_id:'pkg_m30_w2',currency:'USD',tz:CAIRO_TZ,schedules:[{weekday:weekdayOf(D1),start_local:time},{weekday:weekdayOf(addDays(D1,3)),start_local:time}]});
 expect(r.status).toBe(201);expect(r.json.subscription.status).toBe('active');return stringId(r.json.subscription.id);
}
const denial=(r:{status:number;json:any},message:RegExp)=>({status:r.status,code:r.json?.error?.code,messageMatches:typeof r.json?.error?.message==='string'&&message.test(r.json.error.message)});
const domainDenial=async(action:()=>Promise<unknown>)=>{try{await action();return null;}catch(e){expect(e).toBeInstanceOf(ApiError);const a=e as ApiError;return {code:a.code,message:a.message};}};
it.sequential('OD-01 '+proposal+': block child deletion while a subscription, scheduled lessons or booked trial is active (option A, Part 402)',async()=>{
 const t=await bookedTeacher('u_teacher'),f=await familyChild('+12025550140'),sub=await subscribe(f.child,t,'18:00');
 const tr=await req('POST','/trials','sales',{child_id:f.child,teacher_id:t,starts_at:futureAt('20:00'),duration_min:30});expect(tr.status).toBe(201);const trial=stringId(tr.json.trial.id);
 const child=await stmt('SELECT updated_at,deleted_at FROM children WHERE id=?1',f.child).first<{updated_at:string;deleted_at:string|null}>();expect(child?.deleted_at).toBeNull();
 const related=async()=>({sub:await dbrow('subscriptions',sub),lessons:(await stmt("SELECT id,status,deleted_at FROM lessons WHERE subscription_id=?1 ORDER BY id",sub).all()).results,trial:await dbrow('trials',trial)});
 const before=await related();expect(before.sub).toMatchObject({status:'active',deleted_at:null});expect(before.trial).toMatchObject({status:'booked',deleted_at:null});expect(before.lessons.some(l=>l.status==='scheduled'&&l.deleted_at===null)).toBe(true);
 const r=await req('DELETE','/families/'+f.f+'/children/'+f.child,'admin',{expected_updated_at:child!.updated_at});
 const after=await related();const current=await stmt('SELECT deleted_at FROM children WHERE id=?1',f.child).first();
 expect({denial:denial(r,/child|subscription|lesson|trial|active|طفل|اشتراك|حصة|تجربة/i),child:current,related:after}).toEqual({denial:{status:409,code:'conflict',messageMatches:true},child:{deleted_at:null},related:before});
},timeout);
it.sequential('OD-02 '+proposal+': reserve a removed non-primary phone against reuse by another family (Part 402)',async()=>{
 const phone='+12025550142',f=(await createCard('+12025550141',{contacts:[{phone:'+12025550141',relation:'mother',is_primary:true},{phone,relation:'father',is_primary:false}]})).family.id;
 const row=await stmt('SELECT id,updated_at,is_primary FROM family_contacts WHERE family_id=?1 AND phone_e164=?2 AND deleted_at IS NULL',f,phone).first<{id:string;updated_at:string;is_primary:number}>();expect(row?.is_primary).toBe(0);
 const removed=await req('DELETE','/families/'+f+'/contacts/'+row!.id,'admin',{expected_updated_at:row!.updated_at});expect(removed.status).toBe(200);
 expect(await dbrow('family_contacts',row!.id)).toMatchObject({deleted_at:expect.any(String)});
 const before=await counts(['families','family_contacts']),r=await req('POST','/families','admin',cardInput(phone));
 expect({result:denial(r,/phone|number|contact|رقم|هاتف/i),counts:await counts(['families','family_contacts'])}).toEqual({result:{status:409,code:'conflict',messageMatches:true},counts:before});
},timeout);
it.sequential('OD-03 '+proposal+': cap referral reward, separate creator from reward approver and reject referral cycles (Part 395)',async()=>{
 const pair=async(a:string,b:string)=>[(await createCard(a)).family.id,(await createCard(b)).family.id] as const;
 const referral=async(a:string,b:string)=>{const r=await req('POST','/referrals','admin',{referrer_family_id:a,referred_family_id:b});expect(r.status).toBe(201);return r.json.referral as {id:string;updated_at:string};};
 const reward=async(r:{id:string;updated_at:string},amount:number,role:'owner'|'admin')=>{
  const before=await dbrow('referrals',r.id);expect(before).toMatchObject({reward_status:'open'});
  const response=await req('PATCH','/referrals/'+r.id+'/reward',role,{reward_status:'approved',reward_value:amount,reward_currency:'USD',expected_updated_at:r.updated_at});
  return {result:denial(response,/reward|amount|cap|limit|creator|approv|same|مكافأة|حد|منشئ/i),unchanged:JSON.stringify(await dbrow('referrals',r.id))===JSON.stringify(before)};
 };
 const [a,b]=await pair('+12025550143','+12025550144'),[d,e]=await pair('+12025550145','+12025550146'),[g,h]=await pair('+12025550147','+12025550148');
 const cap=await reward(await referral(a,b),Number.MAX_SAFE_INTEGER,'owner'),same=await reward(await referral(d,e),2000,'admin');
 await referral(g,h);const before=await counts(['referrals']),cyclic=await req('POST','/referrals','admin',{referrer_family_id:h,referred_family_id:g});
 const cycle={result:denial(cyclic,/cycle|circular|referral|دائر|ترشيح/i),unchanged:JSON.stringify(await counts(['referrals']))===JSON.stringify(before)};
 // No particular business cap or exact conflict wording is selected by this proposal.
 const proposed=expect.objectContaining({result:expect.objectContaining({status:expect.any(Number),code:expect.stringMatching(/^(validation|conflict|forbidden)$/),messageMatches:true}),unchanged:true});
 expect({cap,same,cycle}).toEqual({cap:proposed,same:proposed,cycle:proposed});
 expect([cap,same,cycle].every(x=>[400,403,409].includes(x.result.status))).toBe(true);
},timeout);
it.sequential('OD-04 '+proposal+': reject negative or absurd ad spend and currency/account mismatch (Part 397)',async()=>{
 const base={date:'2026-01-01',account:'usd',currency:'USD',spend:99,impressions:0,conversations:0,leads:0};
 expect((await req('POST','/meta/spend','marketing',base)).status).toBe(200);
 const results=[];
 for(const [index,over] of [{spend:-1},{spend:Number.MAX_SAFE_INTEGER},{spend:2**53+2},{currency:'EGP'}].entries()){
  const before=await rows('ad_spend_daily'),r=await req('POST','/meta/spend','marketing',{...base,date:'2026-01-0'+(index+2),...over});
  results.push({result:denial(r,/spend|amount|currency|limit|cap|إنفاق|مبلغ|عملة/i),unchanged:JSON.stringify(await rows('ad_spend_daily'))===JSON.stringify(before)});
 }
 expect(results).toHaveLength(4);expect(results.every(r=>[400,409].includes(r.result.status)&&['validation','conflict'].includes(r.result.code)&&r.result.messageMatches&&r.unchanged),'all four malformed/extreme inputs must be refused without a write').toBe(true);
},timeout);
it.sequential('OD-05 '+proposal+': refuse unknown preapproved map ID and make health-check non-upserting (Part 399)',async()=>{
 // The actual preapproved_id references preapproved_map, not families. A
 // nonexistent ULID tests the real lookup; no invented family-ID foreign key.
 const missing=ulid();expect(await dbrow('families',missing)).toBeNull();expect(await dbrow('preapproved_map',missing)).toBeNull();
 const before=await counts(['families','family_contacts','ads_attribution','preapproved_map']);
 const r=await req('POST','/families','admin',cardInput('+12025550149',{preapproved_id:missing}));
 expect(denial(r,/preapproved|message|رسالة/i)).toEqual({status:400,code:'validation',messageMatches:true});expect(await counts(['families','family_contacts','ads_attribution','preapproved_map'])).toEqual(before);
 const settings=()=>stmt("SELECT * FROM settings WHERE key='system.last_health_check'").first(),initial=await settings(),audit=()=>stmt("SELECT COUNT(*) AS n FROM audit_log WHERE entity='settings' AND entity_id='system.last_health_check'").first(),initialAudit=await audit();
 const get=await req('GET','/health',null);expect(get.status).toBe(200);expect(await settings()).toEqual(initial);expect(await audit()).toEqual(initialAudit);
 const post=await req('POST','/system/health-check','owner');expect(post.status).toBe(200);expect(post.json.ok).toBe(true);
 expect({settings:await settings(),audit:await audit()}).toEqual({settings:initial,audit:initialAudit});
},timeout);
it.sequential('OD-06 '+proposal+': report drill-down accepts 500 rows, rejects 501 with Arabic message and no export promise (Parts 401/398)',async()=>{
 // Same valid sequential history fixture as billing-ledger-reports-hardening.
 const e=await createExpense(o(),{expense:{category_code:'software',currency:'USD',amount:100,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:null},idempotency_key:key()});
 for(let start=2;start<=499;start+=20){
  const batch:D1PreparedStatement[]=[];
  for(let version=start;version<=Math.min(start+19,499);version++)batch.push(stmt("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,created_at,created_by) VALUES(?1,?2,?3,'draft','software','USD',100,?4,'software_provider',?5,?6,'user:u_owner')",ulid(),e.expense_id,version,day,version%2===0?'hosting_service':'software_subscription',at));
  await env.DB.batch(batch);
 }
 const confirmed=await confirmExpense(o(),{expense_id:e.expense_id,expected_version:499,deferral_reason:null});if(!confirmed.journal_id)throw Error('missing confirmed journal');
 const j=await readLedgerJournal(o(),confirmed.journal_id);expect(j.source.history).toHaveLength(500);expect(j.source.history[499]).toMatchObject({version:500,status:'confirmed'});
 const v=await voidExpense(o(),{expense_id:e.expense_id,expected_version:500,reason_code:'correction'});if(!v.journal_id)throw Error('missing void journal');
 expect(await stmt('SELECT COUNT(*) AS n FROM expense_history WHERE expense_id=?1',e.expense_id).first()).toEqual({n:501});
 const before=await snapshot(),errors=await Promise.all([confirmed.journal_id,v.journal_id].map(id=>domainDenial(()=>readLedgerJournal(o(),id))));
 expect(await snapshot()).toEqual(before);expect(API_ERROR_STATUS.conflict).toBe(409);
 for(const err of errors){expect(err).toMatchObject({code:'conflict',message:expect.stringMatching(/[\u0600-\u06ff]/)});expect(err!.message).not.toMatch(/export|تصدير|تنزيل/i);}
},timeout);
it.sequential('OD-07 '+proposal+': refuse or flag overlapping scheduled lessons for one teacher at the storage boundary (Part 396)',async()=>{
 const t=await bookedTeacher('u_teacher2'),a=await familyChild('+12025550150'),b=await familyChild('+12025550151'),sa=await subscribe(a.child,t,'18:00'),sb=await subscribe(b.child,t,'20:00');
 const first=await stmt("SELECT id,starts_at,duration_min FROM lessons WHERE subscription_id=?1 AND status='scheduled' AND deleted_at IS NULL ORDER BY starts_at LIMIT 1",sa).first<{id:string;starts_at:string;duration_min:number}>();
 expect(first).not.toBeNull();expect(await stmt("SELECT id FROM lessons WHERE subscription_id=?1 AND status='scheduled' AND deleted_at IS NULL LIMIT 1",sb).first()).not.toBeNull();
 const id=ulid();let rejected=false;
 // Direct local fixture insert, no trigger removal. This is a storage-level
 // proposal; ordinary subscription/lesson booking already has conflict checks.
 try{await run("INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,'scheduled',?7,?7,'user:u_admin')",id,sb,b.f,t,first!.starts_at,first!.duration_min,at);}
 catch(e){if(!/overlap|conflict|teacher.*busy/i.test(String(e)))throw e;rejected=true;}
 const stored=await dbrow('lessons',id),flag=await stmt("SELECT id FROM lesson_conflicts WHERE teacher_id=?1 AND subscription_id=?2 AND starts_at=?3 AND status='open' AND deleted_at IS NULL",t,sb,first!.starts_at).first();
 expect(await dbrow('lessons',first!.id)).toMatchObject({status:'scheduled',teacher_id:t});expect(rejected?stored===null:stored!==null&&flag!==null,'the overlapping insert must be refused atomically or explicitly flagged').toBe(true);
},timeout);
it.sequential('OD-08 '+proposal+': credit-note and payroll creator must differ from confirmer (Part 315)',async()=>{
 const f=(await createCard('+12025550152')).family.id,i=(await invoice(f)).id,t=await teacher();
 const n=await createCreditNote(c(),{invoice_id:i,amount:100,currency:'USD',reason_code:'correction',idempotency_key:key()});
 const p=await createPayroll(c(),{payroll:{category_code:'teacher_pay',currency:'USD',amount:1000,period_start:'2026-01-01',period_end:day,teacher_id:t},idempotency_key:key()});
 const noteBefore=await readCreditNote(o(),n.credit_note_id),payBefore=await readPayrollDraft(o(),p.payroll_id);expect(noteBefore).toMatchObject({status:'draft'});expect(payBefore).toMatchObject({status:'draft'});
 const outcomes=[];
 for(const action of [()=>confirmCreditNote(c(),n.credit_note_id),()=>confirmPayroll(c(),{payroll_id:p.payroll_id,expected_version:1,deferral_reason:null})]){
  const before=await snapshot(),err=await domainDenial(action);outcomes.push({err,unchanged:JSON.stringify(await snapshot())===JSON.stringify(before)});
 }
 expect(outcomes).toHaveLength(2);
 expect(outcomes.every(x=>x.err!==null&&['conflict','forbidden','validation'].includes(x.err.code)&&/creator|approv|confirm|different|same|distinct|منشئ|اعتماد/i.test(x.err.message)&&x.unchanged),'both same-actor confirmations must be refused atomically').toBe(true);
},timeout);

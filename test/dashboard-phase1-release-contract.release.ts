// Explicit release gate only: npx vitest run --config vitest.release.config.ts
// RED tests-first contract, not an implementation or an approved policy.
// DTO: 70926705d5a4180c82df5165e840842a3df83e44; proposed routes (not registered
// at 0a7f4d60): DASHBOARD-PHASE1-API-PERMISSIONS.md @ 5381e6df4802770b2bc0851bf78f3d935560c4ea, §3.
// Run only on isolated fictional D1. Missing route = failing release gate.
// Owner definitions, coverage proof, reconciled managed invoices and cutoff
// still require the approved integration fixture. Never fabricate readiness.
import { applyD1Migrations,env,reset } from 'cloudflare:test';
import { afterEach,expect,it } from 'vitest';
import type { Role } from '../src/contracts/types';
import { ulid } from '../src/shared/ulid';
import { frt,req } from './support/families-harness';
import { call } from './support/harness';
import { resetFreshFamilyDb } from './support/fresh-family-db';

const prefix='/reports/dashboard/v1/',attr='attribution',money='collections';
const common=['metric_key','period','as_of','currency','n','n_unit','small_sample','availability','reason_code','source'];
const fields={
 meta_cost_per_conversation:['spend_minor','conversations','cost_per_conversation_minor','spend_basis','observed_days'],
 meta_cost_per_lead:['spend_minor','leads','cost_per_lead_minor','spend_basis','observed_days'],
 attribution_coverage:['eligible_families','matched_first_touch_families','organic_families','referral_families','manual_families','ambiguous_families','unknown_families','coverage_percent'],
 hours_churn:['opening_hours','stopped_hours','lost_hours','reduction_hours','erased_hours','hours_churn_percent'],
 student_churn:['students_active_start','students_stopped','student_churn_percent'],
 trial_outcomes:['scheduled_attempts','attended','no_show','cancelled','rescheduled','booked_unresolved','report_submitted','offer_sent'],
 trial_no_show_rate:['attended','no_show','resolved_attempts','no_show_percent','attendance_percent'],
 cash_collections:['gross_receipts_minor','recorded_refunds_minor','cash_corrections_minor','net_cash_minor'],
 invoice_collection_rate:['due_net_minor','allocated_cash_net_minor','noncash_settlement_minor','collection_percent'],
 overdue_receivables:['overdue_amount_minor','overdue_invoice_count','grace_days']
} as const;
type Key=keyof typeof fields;type Row=Record<string,unknown>;
const monetary:Key[]=['meta_cost_per_conversation','meta_cost_per_lead','cash_collections','invoice_collection_rate','overdue_receivables'];
const reasonCodes=['missing_source','incomplete_period','zero_denominator','incomplete_attribution','missing_fx','unreconciled','insufficient_history','invalid_source','unsupported_basis','privacy_suppressed'];
const source:Record<Key,string>={meta_cost_per_conversation:'meta_daily',meta_cost_per_lead:'meta_daily',attribution_coverage:'attribution_acquisition',hours_churn:'reports_hours',student_churn:'reports_hours',trial_outcomes:'trials',trial_no_show_rate:'trials',cash_collections:'billing_source',invoice_collection_rate:'billing_source',overdue_receivables:'billing_source'};
const unit:Record<Key,string>={meta_cost_per_conversation:'meta_conversation',meta_cost_per_lead:'meta_lead',attribution_coverage:'family',hours_churn:'opening_student',student_churn:'opening_student',trial_outcomes:'trial_attempt',trial_no_show_rate:'trial_attempt',cash_collections:'payment',invoice_collection_rate:'invoice',overdue_receivables:'invoice'};
const main:Record<Key,string>={meta_cost_per_conversation:'cost_per_conversation_minor',meta_cost_per_lead:'cost_per_lead_minor',attribution_coverage:'coverage_percent',hours_churn:'hours_churn_percent',student_churn:'student_churn_percent',trial_outcomes:'scheduled_attempts',trial_no_show_rate:'no_show_percent',cash_collections:'net_cash_minor',invoice_collection_rate:'collection_percent',overdue_receivables:'overdue_amount_minor'};
const exact=(v:unknown,k:readonly string[])=>{expect(v!==null&&typeof v==='object'&&!Array.isArray(v)).toBe(true);expect(Object.keys(v as Row).sort()).toEqual([...k].sort());};
const requireRoutes=(...names:string[])=>{for(const name of names)expect(frt.routes.some(({route})=>route.method==='GET'&&route.path===prefix+name),'RED: proposed dashboard route not implemented: '+prefix+name).toBe(true);};
let owned=false;
async function fresh(){
 if(env.APP_ENV!=='local')throw Error('RED: local test binding required');
 for(const t of ['users','families','invoices','payments','payment_allocations','ads_attribution','ad_spend_daily'])if(await env.DB.prepare('SELECT 1 FROM '+t+' LIMIT 1').first())throw Error('RED: fixture storage not empty: '+t);
 owned=true;await resetFreshFamilyDb();
}
afterEach(async()=>{if(!owned)return;if(env.APP_ENV!=='local')throw Error('refusing non-local reset');owned=false;await reset();await applyD1Migrations(env.DB,env.TEST_MIGRATIONS);},120000);
const url=(name:string,month:string)=>prefix+name+'?month='+month;
const read=(name:string,month:string,role:Role='admin')=>req('GET',url(name,month),role);
const nextMonth=(month:string)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1)).toISOString().slice(0,10);
// The proposed documents specify metric rows but not a finalized envelope.
// This provisional adapter accepts only row/array/exact rows wrapper, never
// a nested raw detail payload. Replace with the approved envelope at integration.
function responseRows(v:unknown):Row[]{
 if(Array.isArray(v))return v as Row[];
 if(v&&typeof v==='object'&&Object.hasOwn(v,'metric_key'))return [v as Row];
 exact(v,['rows']);const rows=(v as Row).rows;expect(Array.isArray(rows)).toBe(true);return rows as Row[];
}
function assertRow(row:Row,month:string){
 const k=row.metric_key as Key;expect(Object.hasOwn(fields,k),'unknown metric key').toBe(true);exact(row,[...common,...fields[k]]);
 expect(row.source).toBe(source[k]);expect(row.n_unit).toBe(unit[k]);expect(monetary.includes(k)?['USD','EGP'].includes(String(row.currency)):row.currency===null).toBe(true);
 exact(row.period,['from','to','timezone']);expect(row.period).toEqual({from:month+'-01',to:nextMonth(month),timezone:'Africa/Cairo'});
 expect(typeof row.as_of==='string'&&Number.isFinite(Date.parse(row.as_of))).toBe(true);
 if(row.n===null)expect(row.small_sample).toBeNull();else{expect(Number.isSafeInteger(row.n)&&!Object.is(row.n,-0)&&Number(row.n)>=0).toBe(true);expect(row.small_sample).toBe(Number(row.n)<20);}
 if(row.availability==='unavailable'){expect(reasonCodes).toContain(row.reason_code);expect(row[main[k]]).toBeNull();}
 else{expect(row.availability).toBe('available');expect(row.reason_code).toBeNull();expect(typeof row[main[k]]).toBe('number');}
 for(const field of fields[k]){
  const v=row[field];if(field==='spend_basis'){expect(['reported_spend','charged_spend']).toContain(v);continue;}
  if(v===null)continue;expect(typeof v==='number'&&Number.isFinite(v)&&!Object.is(v,-0)).toBe(true);
  if(field.endsWith('_minor')){expect(Number.isSafeInteger(v)).toBe(true);if(field!=='net_cash_minor')expect(Number(v)).toBeGreaterThanOrEqual(0);}
 }
 expect(JSON.stringify(row)).not.toContain('Fictional DC');
}
function rowsOf(reply:Awaited<ReturnType<typeof req>>,month:string,keys:readonly Key[]){
 expect(reply.status,'registered aggregate must return its contract, not a detail route').toBe(200);
 const rows=responseRows(reply.json);expect(rows.length).toBeGreaterThan(0);for(const r of rows)assertRow(r,month);
 expect(rows.map(r=>String(r.metric_key)+':'+String(r.currency??'none')).sort()).toEqual(keys.flatMap(k=>monetary.includes(k)?[k+':USD',k+':EGP']:[k+':none']).sort());return rows;
}
const coverage=async(month:string,role:Role='admin')=>rowsOf(await read(attr,month,role),month,['attribution_coverage'])[0]!;
function withheld(r:Row,reason?:string){
 expect(r.availability).toBe('unavailable');if(reason)expect(r.reason_code).toBe(reason);
 for(const k of ['n','small_sample',...fields.attribution_coverage])expect(r[k],k+' must not disclose a suppressed count').toBeNull();
}
function released(r:Row,matched:number,organic:number){
 // Positive control: an always-unavailable implementation is not a passing
 // suppressor. Source/owner readiness must be provided by the real integration.
 const n=matched+organic;expect(r.availability,'complete approved cohort fixture / release implementation required').toBe('available');
 expect(r).toMatchObject({eligible_families:n,matched_first_touch_families:matched,organic_families:organic,referral_families:0,manual_families:0,ambiguous_families:0,unknown_families:0,n,small_sample:false,coverage_percent:100*matched/n,reason_code:null});
}
const sql=(s:string,...a:unknown[])=>env.DB.prepare(s).bind(...a);
const run=async(s:string,...a:unknown[])=>sql(s,...a).run();
const at=(m:string)=>m+'-15T12:00:00.000Z';
const campaign='987654321'; // fictional numeric campaign key, not a live account
// Actual existing source columns only. created_at/clicked_at are synthetic
// candidate cohort evidence, NOT approved first-conversation or completeness
// semantics. If the eventual implementation needs further evidence/mapping,
// these positive controls must fail setup until that approved fixture exists.
async function family(month:string,kind:'matched'|'organic'|'unknown'){
 const id=ulid(),stamp=at(month),key=kind==='matched'?'whatsapp_ad':kind==='organic'?'organic_whatsapp':'other';
 await run("INSERT INTO families(id,parent_name,email,source_key,next_step,next_step_at,assignee_id,notes,created_at,updated_at) VALUES(?1,'Fictional DC parent','fictional.dc@example.test',?2,'Fictional DC next',?3,'u_sales','Fictional DC note',?3,?3)",id,key,stamp);
 if(kind==='matched')await run("INSERT INTO ads_attribution(id,family_id,ctwa_clid,campaign_id,ad_account,clicked_at,touch,created_at,updated_at) VALUES(?1,?2,'Fictional DC click',?3,'usd',?4,'first',?4,?4)",ulid(),id,campaign,stamp);
 return id;
}
async function cohort(month:string,matched:number,organic:number,unknown:number){
 if(matched)await run("INSERT INTO ad_spend_daily(id,date,account,campaign_id,spend,currency,impressions,conversations,leads,created_at,updated_at) VALUES(?1,?2,'usd',?3,1000,'USD',1000,100,50,?4,?4)",ulid(),month+'-15',campaign,at(month));
 for(const [kind,n] of [['matched',matched],['organic',organic],['unknown',unknown]] as const)for(let i=0;i<n;i++)await family(month,kind);
}
it.sequential('DC-T02 release: k=20 and complementary small cells on real cohort reads',async()=>{
 requireRoutes(attr);await fresh();
 const cases=[{month:'2026-01',matched:0,organic:0,unknown:0,show:false},{month:'2026-02',matched:1,organic:0,unknown:0,show:false},{month:'2026-03',matched:19,organic:0,unknown:0,show:false},{month:'2026-04',matched:20,organic:0,unknown:0,show:true},{month:'2026-05',matched:19,organic:0,unknown:1,show:false},{month:'2026-06',matched:99,organic:0,unknown:1,show:false},{month:'2026-07',matched:20,organic:20,unknown:0,show:true}] as const;
 for(const c of cases)await cohort(c.month,c.matched,c.organic,c.unknown);
 // Missing source / unknown n must be withheld too; no fabricated zero.
 withheld(await coverage('2026-08'));
 for(const c of cases){const row=await coverage(c.month);if(c.show)released(row,c.matched,c.organic);else withheld(row,c.matched===0?undefined:'privacy_suppressed');}
},120000);
const assertError=(r:Awaited<ReturnType<typeof req>>,status:400|401|403)=>{expect(r.status).toBe(status);exact(r.json,['error']);exact(r.json.error,['code','message']);expect(r.json.error.code).toBe(status===400?'validation':status===401?'unauthorized':'forbidden');expect(typeof r.json.error.message).toBe('string');expect(r.json.error.message).not.toContain('Fictional DC');};
it.sequential('DC-T03 release: fixed months, whole-metric suppression, repeat/cross-role and revised cohort controls',async()=>{
 requireRoutes(attr);await fresh();await cohort('2026-01',19,0,1);await cohort('2026-02',20,20,0);
 const suppressed=await coverage('2026-01'),published=await coverage('2026-02');withheld(suppressed,'privacy_suppressed');released(published,20,20);
 for(const role of ['owner','admin'] as const){withheld(await coverage('2026-01',role),'privacy_suppressed');expect(await coverage('2026-02',role)).toEqual(published);}
 for(const extra of ['&from=2026-01-15&to=2026-02-15','&campaign_id='+campaign,'&family_id='+ulid(),'&month=2026-02','&group_by=account'])assertError(await req('GET',url(attr,'2026-01')+extra,'admin'),400);
 // A revision introducing a small cell must not release a new differencable
 // total. An immutable previous snapshot may remain identical, or be withheld.
 await family('2026-02','unknown');const revision=await coverage('2026-02');if(revision.availability==='available')expect(revision).toEqual(published);else withheld(revision,'privacy_suppressed');
 expect(await coverage('2026-02','owner')).toEqual(revision);
 // Exports / other future aggregates and cross-release inference still need
 // integration-wide tests once those approved release surfaces actually exist.
},120000);
const payAt=at('2026-01');
async function invoice(f:string,currency:'USD'|'EGP'){
 const id=ulid();await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05',?3,1000,0,1000,'open',?4,?4)",id,f,currency,payAt);return id;
}
async function receipt(f:string,kind:'payment'|'refund',currency:'USD'|'EGP',amount:number,serial:number,deleted=false,date=payAt){
 const id=ulid(),hash=serial.toString(16).padStart(64,'0');
 await run('INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at,deleted_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?7,?6,?6,?8)',id,f,kind,amount,currency,date,hash,deleted?date:null);return id;
}
const allocate=(p:string,i:string,currency:'USD'|'EGP',amount:number)=>run("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,'partial',?6,?6)",ulid(),p,i,currency,amount,payAt);
async function cashFixture(){
 const f=await family('2026-01','organic'),a=await invoice(f,'USD'),b=await invoice(f,'USD'),e=await invoice(f,'EGP'),usd=await receipt(f,'payment','USD',300,1),egp=await receipt(f,'payment','EGP',500,2),refund=await receipt(f,'refund','USD',70,3);
 await receipt(f,'payment','USD',999,4,true);await receipt(f,'payment','USD',777,5,false,at('2026-02'));
 await allocate(usd,a,'USD',100);await allocate(usd,b,'USD',200);await allocate(egp,e,'EGP',500);
 await run("UPDATE invoices SET status='partial' WHERE family_id=?1",f);return {a,b,refund};
}
const financeRows=async()=>rowsOf(await read(money,'2026-01'), '2026-01',['cash_collections','invoice_collection_rate','overdue_receivables']);
const pick=(rows:Row[],key:Key,currency:string)=>{const r=rows.find(x=>x.metric_key===key&&x.currency===currency);expect(r).toBeDefined();return r!;};
it.sequential("DC-T04 release: gross receipt numerator/count are live kind='payment', not refund, deleted, other month or allocation row count",async()=>{
 requireRoutes(money);await fresh();await cashFixture();
 const rows=await financeRows();
 for(const [currency,amount] of [['USD',300],['EGP',500]] as const){
  const row=pick(rows,'cash_collections',currency);
  // Net may remain unavailable pending reconciliation; independently verified
  // gross components must still use the receipt predicate and exact count.
  expect(row.gross_receipts_minor,'approved complete/reconciled fixture required').toBe(amount);expect(row.n).toBe(1);expect(row.n_unit).toBe('payment');expect(row.small_sample).toBe(true);
 }
},120000);
it.sequential("DC-T05 release: cash allocation numerator excludes refunds, with independent due-invoice cohort",async()=>{
 requireRoutes(money);await fresh();const s=await cashFixture();
 // Current DDL disallows a refund allocation. Do not disable triggers to invent
 // illegal historical rows; actual legacy corruption and credit settlements
 // require an approved fixture on a finance integration checkout.
 await expect(allocate(s.refund,s.a,'USD',70)).rejects.toThrow(/billing_allocation_conflict/);
 const rows=await financeRows();
 for(const [currency,due,cash,pct,n] of [['USD',2000,300,15,2],['EGP',1000,500,50,1]] as const){
  const row=pick(rows,'invoice_collection_rate',currency);
  expect(row.availability,'approved managed invoice / history / reconciliation fixture required').toBe('available');
  expect(row).toMatchObject({due_net_minor:due,allocated_cash_net_minor:cash,noncash_settlement_minor:0,collection_percent:pct,n,n_unit:'invoice'});
 }
},120000);
it.sequential('DC-T06 release: registered real HTTP aggregate DTOs, explicit currency, unavailable/null and role boundaries',async()=>{
 const routes=[['ad-spend',['meta_cost_per_conversation','meta_cost_per_lead']],['attribution',['attribution_coverage']],['hours',['hours_churn','student_churn']],['trials',['trial_outcomes','trial_no_show_rate']],['collections',['cash_collections','invoice_collection_rate','overdue_receivables']]] as const;
 requireRoutes(...routes.map(([name])=>name));await fresh();
 for(const [name,ks] of routes){
  for(const role of ['owner','admin','marketing','sales','coordinator','teacher'] as const){
   const allowed=role==='owner'||role==='admin'||(role==='marketing'&&name!=='collections');
   const reply=await read(name,'2026-01',role);if(!allowed){assertError(reply,403);continue;}
   const rows=rowsOf(reply,'2026-01',ks);for(const row of rows)if(row.availability==='unavailable')expect(row[main[row.metric_key as Key]]).toBeNull();
  }
  assertError(await req('GET',url(name,'2026-01'),null),401);
  const token=await call(frt,'GET','/api'+url(name,'2026-01'),{token:'reports.read,adSpend.read,families.read,trials.read,subscriptions.aggregate,billing.read,billing.recordPayment'});
  assertError({status:token.status,json:await token.json()},403);
  assertError(await req('GET',url(name,'2026-13'),'admin'),400);
  assertError(await req('GET',url(name,'2026-01')+'&fields=email','admin'),400);
 }
},120000);

// DD-O7: PROPOSAL / OPEN, owner unconfirmed; not approved policy. Real in-process HTTP
// against isolated fictional D1 only. Existing release tests above are unchanged.
import { createCard, n as ddCount } from './support/families-harness';
import { addDays, CAIRO_TZ, cairoToday, zonedToUtc } from '../src/shared/time';
import { runJobBatch } from '../src/worker/jobs';
import { seedUser as ddSeedUser, send as ddAuthSend, PW as DD_FAKE_PW } from './support/auth-harness';
import { usernameKey } from '../src/modules/core/auth';
import { scopeFor } from '../src/contracts/permissions';
const ddHidden=(value:unknown)=>value===null||value===undefined;
const DD_NOTE='Fictional DD-O7 lesson note',DD_CHILD_NOTE='Fictional DD-O7 child note',DD_EMAIL='fictional.dd-o7@example.test',DD_PLAN='Fictional DD-O7 trial plan';
async function ddFamily(phone:string,assignee_id='u_sales'){return (await createCard(phone,{assignee_id,email:DD_EMAIL})).family.id;}
async function ddChild(phone:string,assignee='u_sales'){
 const familyId=await ddFamily(phone,assignee),r=await req('POST','/families/'+familyId+'/children','admin',{name:'Fake DD child',notes:DD_CHILD_NOTE});
 expect(r.status,'fictional child setup').toBe(201);expect(r.json.children).toHaveLength(1);
 return {familyId,childId:r.json.children[0].id as string};
}
async function ddTeacher(user_id='u_teacher'){
 const t=await req('POST','/teachers','admin',{name:'Fake DD teacher '+user_id,gender:'female',user_id,max_weekly_minutes:600});
 expect(t.status,'fictional teacher setup').toBe(201);const id=t.json.teacher.id as string;
 for(let weekday=0;weekday<7;weekday++)expect((await req('POST','/teachers/'+id+'/availability','admin',{weekday,start_local:'16:00',end_local:'23:00'})).status).toBe(201);
 return id;
}
const ddSchedules=(time='18:00')=>[1,3].map(weekday=>({weekday,start_local:time}));
const ddSeedPrices=()=>env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter(l=>!l.startsWith('--')).join('\n')).run();
const ddPrice=()=>run("INSERT INTO price_list(id,package_id,currency,amount,effective_from,created_at,updated_at) VALUES('fake_dd_price','pkg_m30_w2','USD',4800,'2020-01-01',?1,?1)",new Date().toISOString());
async function ddSubscription(child_id:string,teacher_id:string,time:string){
 const r=await req('POST','/subscriptions','coordinator',{child_id,teacher_id,package_id:'pkg_m30_w2',currency:'USD',tz:CAIRO_TZ,schedules:ddSchedules(time)});
 expect(r.status,'fictional subscription setup').toBe(201);return r.json.subscription.id as string;
}
async function ddImport(child_id:string,teacher_id:string,agreed_amount:number,package_id='pkg_m30_w2',time='18:00'){
 const session=await req('POST','/imports','admin',{});expect(session.status).toBe(201);
 const staged=await req('POST','/imports/'+session.json.id+'/subscriptions','admin',{row_number:1,cells:{child_id,teacher_id,package_id,agreed_amount,currency:'USD',start_date:'2020-06-01',tz:CAIRO_TZ,schedules:ddSchedules(time)}});
 expect(staged.status,'fictional import staging').toBe(202);expect(await runJobBatch(env,frt,staged.json.job_id)).toBe('done');
 const outcome=await sql('SELECT status,reason_key FROM import_subscription_rows WHERE id=?1',staged.json.id).first<{status:string;reason_key:string|null}>();
 expect(outcome?.status,'import must preserve legacy records').toBe('succeeded');
 const subscription=await sql('SELECT agreed_amount,source,price_list_id FROM subscriptions WHERE child_id=?1',child_id).first();
 expect(subscription).toMatchObject({agreed_amount,source:'import',price_list_id:null});return outcome!;
}
it.sequential('DD-O7.1 PROPOSAL / OPEN (owner unconfirmed): both referral families in sales own scope; proposed 404 and no write',async()=>{
 await fresh();
 // u_sales is the fictional sales_other relative to a family owned by u_sales2.
 const own=await ddFamily('+12125550131'),foreign=await ddFamily('+12125550132','u_sales2');
 const targets=await Promise.all(['+12125550133','+12125550134','+12125550135','+12125550136'].map(p=>ddFamily(p)));
 const post=(role:Role,referrer_family_id:string,referred_family_id:string)=>req('POST','/referrals',role,{referrer_family_id,referred_family_id});
 for(const [role,referrer,target] of [['sales',own,targets[0]!],['owner',foreign,targets[1]!],['admin',foreign,targets[2]!]] as const){
  expect((await post(role,referrer,target)).status,'allowed referral: '+role).toBe(201);
  expect(await ddCount('SELECT COUNT(*) AS n FROM referrals WHERE referrer_family_id=?1 AND referred_family_id=?2',referrer,target)).toBe(1);
 }
 // The exact denial status (404) is a proposal, not specified by the decision table.
 const rejected=await post('sales',foreign,targets[3]!);
 expect({status:rejected.status,rows:await ddCount('SELECT COUNT(*) AS n FROM referrals WHERE referred_family_id=?1',targets[3]!)}).toEqual({status:404,rows:0});
},120000);
async function ddLessonFixture(){
 await fresh();await ddSeedPrices();const teacher=await ddTeacher(),otherTeacher=await ddTeacher('u_teacher2'),a=await ddChild('+12125550141'),b=await ddChild('+12125550142','u_sales2');
 const own=await ddSubscription(a.childId,teacher,'18:00'),other=await ddSubscription(b.childId,otherTeacher,'20:00');
 for(const [id,note] of [[own,DD_NOTE+' A'],[other,DD_NOTE+' B']] as const){
  expect(await ddCount('SELECT COUNT(*) AS n FROM lessons WHERE subscription_id=?1',id)).toBeGreaterThan(0);await run('UPDATE lessons SET note=?1 WHERE subscription_id=?2',note,id);
 }
 const admin=await req('GET','/lessons','admin');expect(admin.status).toBe(200);
 const rows=admin.json.lessons as Row[];expect(new Set(rows.map(r=>r.subscription_id))).toEqual(new Set([own,other]));expect(rows.every(r=>r.note===DD_NOTE+(r.subscription_id===own?' A':' B'))).toBe(true);
 return {own,other,rows};
}
type DDReply=Awaited<ReturnType<typeof req>>;
const ddLessonIds=(rows:Row[])=>rows.map(r=>String(r.id)).sort();
function ddDenied(r:DDReply,protectedValues:readonly string[]){
 expect([401,403,404],'controlled authorization denial, not an unexpected error').toContain(r.status);
 const body=JSON.stringify(r.json);for(const v of protectedValues)expect(body,'denial must not disclose fixture data').not.toContain(v);
}
function ddVisibleLessons(r:DDReply,allowed:Row[],all:Row[]){
 const protectedRows=all.filter(x=>!allowed.some(y=>y.id===x.id)),protectedIds=protectedRows.map(x=>String(x.id)),privateNotes=protectedRows.map(x=>String(x.note));
 if(r.status!==200){ddDenied(r,[...protectedIds,...privateNotes]);return [];}
 expect(Array.isArray(r.json.lessons)).toBe(true);const visible=r.json.lessons as Row[],ids=ddLessonIds(visible);
 expect(new Set(ids).size,'duplicate lesson').toBe(ids.length);
 for(const row of visible){const source=allowed.find(x=>x.id===row.id);expect(source,'row outside authorized upper bound').toBeDefined();expect(row.subscription_id).toBe(source?.subscription_id);}
 const payload=JSON.stringify(r.json);for(const v of [...protectedIds,...privateNotes])expect(payload,'out-of-scope data').not.toContain(v);
 return visible;
}
// A grant is an upper bound, not a decision that every allowed row must be sent.
// Teacher ownership is already defined by teacher_id; sales own means assigned
// family in this fixture. No coordinator-own mapping has been approved/tested.
function ddLessonAllowed(role:Role|null,rows:Row[],own:string){
 if(role===null)return [];
 const scope=scopeFor(role,'subscriptions.read');
 if(scope==='all')return rows;
 if(scope==='own'&&(role==='teacher'||role==='sales'))return rows.filter(x=>x.subscription_id===own);
 return []; // unknown/missing scope must fail closed until defined
}
it.sequential('DD-O7.2a control: lesson row authorization upper bound under all/own/denied choices',async()=>{
 const {own,other,rows}=await ddLessonFixture(),ownRows=rows.filter(r=>r.subscription_id===own);
 expect(ownRows.length).toBeGreaterThan(0);expect(ownRows.length).toBeLessThan(rows.length);
 for(const role of ['coordinator','sales','teacher','marketing',null] as const){
  const allowed=ddLessonAllowed(role,rows,own),r=await req('GET','/lessons',role);
  if(role===null||scopeFor(role,'subscriptions.read')===null){ddDenied(r,ddLessonIds(rows));continue;}
  const visible=ddVisibleLessons(r,allowed,rows);
  if(role==='teacher')expect(ddLessonIds(visible),'existing teacher-own positive control').toEqual(ddLessonIds(ownRows));
  for(const id of [own,other])ddVisibleLessons(await req('GET','/lessons?subscription_id='+id,role),allowed.filter(x=>x.subscription_id===id),rows);
 }
 // PROPOSAL / OPEN (owner unconfirmed): exact all/own audience for sales
 // and coordinator; not asserted or made a release requirement here.
},120000);
it.sequential('DD-O7.2b control: note isolation independent of open lesson note visibility choices',async()=>{
 const {own,other,rows}=await ddLessonFixture();
 for(const role of ['coordinator','sales','teacher','marketing',null] as const){
  for(const id of [own,other]){
   const r=await req('GET','/lessons?subscription_id='+id,role),allowed=ddLessonAllowed(role,rows,own).filter(x=>x.subscription_id===id);
   if(role===null||scopeFor(role,'subscriptions.read')===null){ddDenied(r,[DD_NOTE+' A',DD_NOTE+' B']);continue;}
   const visible=ddVisibleLessons(r,allowed,rows);
   for(const row of visible){
    const note=allowed.find(x=>x.id===row.id)?.note;
    expect(ddHidden(row.note)||row.note===''||row.note===note,'note must be hidden or exactly the authorized row note').toBe(true);
   }
  }
 }
 // PROPOSAL / OPEN (owner unconfirmed): which authorized roles see notes,
 // including sales/coordinator and conflict notes (not tested here).
 // Do not select a role-specific note visibility option before owner approval.
},120000);
it.sequential('DD-O7.3 control: Meta spend honors granted access and fails closed; field audience remains open',async()=>{
 await fresh();const sample={date:'2026-01-01',account:'egp',currency:'EGP',spend:10000,spend_charged:11700,egp_per_usd:'50.1200',impressions:20,conversations:3,leads:1};
 expect((await req('POST','/meta/spend','owner',sample)).status).toBe(200);
 const route='/meta/spend?from=2026-01-01&to=2026-02-01',ownerRead=await req('GET',route,'owner');
 expect(ownerRead.status).toBe(200);expect(ownerRead.json.rows).toHaveLength(1);expect(ownerRead.json.rows[0]).toMatchObject(sample);
 const protectedValues=['11700','50.1200',String(ownerRead.json.rows[0].id)];
 expect(ownerRead.json.rows[0].id).toBeTruthy();
 for(const role of ['admin','sales','marketing','coordinator','teacher',null] as const){
  const r=await req('GET',route,role);
  if(role===null||scopeFor(role,'adSpend.read')!=='all'){ddDenied(r,protectedValues);continue;}
  if(r.status!==200){ddDenied(r,protectedValues);continue;}
  expect(Array.isArray(r.json.rows)).toBe(true);expect(r.json.rows.length).toBeLessThanOrEqual(1);
  for(const row of r.json.rows as Row[]){
   expect(row.id).toBe(ownerRead.json.rows[0].id);
   for(const [k,v] of Object.entries(sample))if(!ddHidden(row[k]))expect(row[k],'returned field must match source: '+k).toBe(v);
  }
 }
 // PROPOSAL / OPEN (owner unconfirmed): owner/admin-only, other audiences
 // or field-level projection. No audience choice is asserted; fields query
 // support and role-specific field grants remain untested until specified.
},120000);
it.sequential('DD-O7.4 PROPOSAL / OPEN (owner unconfirmed): phone lookup must not disclose out-of-scope family existence',async()=>{
 await fresh();const ownPhone='+12125550151',otherPhone='+12125550152',own=await ddFamily(ownPhone),other=await ddFamily(otherPhone,'u_sales2');
 const lookup=(phone:string,role:Role)=>req('GET','/families/lookup?phone='+encodeURIComponent(phone),role);
 const a=await lookup(ownPhone,'sales'),b=await lookup(otherPhone,'admin');expect(a.status).toBe(200);expect(a.json).toMatchObject({exists:true,family_id:own});expect(b.status).toBe(200);expect(b.json).toMatchObject({exists:true,family_id:other});
 const r=await lookup(otherPhone,'sales');expect(r.status===404||(r.status===200&&r.json.exists===false&&r.json.family_id==null),'proposed own-scope existence privacy').toBe(true);
},120000);
it.sequential('DD-O7.5a PROPOSAL / OPEN (owner unconfirmed): marketing family views redact email and child notes',async()=>{
 await fresh();const f=await ddChild('+12125550161'),path='/families/'+f.familyId;
 const a=await req('GET',path,'admin');expect(a.status).toBe(200);expect(a.json.family.email).toBe(DD_EMAIL);expect(a.json.children[0].notes).toBe(DD_CHILD_NOTE);
 // Coverage gap: parent/family notes, referrals and qualification answers are NOT tested here.
 const m=await req('GET',path,'marketing');expect(m.status).toBe(200);expect(m.json.children).toHaveLength(1);
 expect.soft(ddHidden(m.json.family.email),'proposed email redaction').toBe(true);expect.soft(ddHidden(m.json.children[0].notes),'proposed child note redaction').toBe(true);
},120000);
it.sequential('DD-O7.5b PROPOSAL / OPEN (owner unconfirmed): marketing trial views redact report and link-sent metadata',async()=>{
 await fresh();const f=await ddChild('+12125550162'),teacher_id=await ddTeacher(),starts_at=zonedToUtc(addDays(cairoToday(new Date()),14),'18:00',CAIRO_TZ).toISOString();
 const booked=await req('POST','/trials','admin',{child_id:f.childId,teacher_id,starts_at,duration_min:30});expect(booked.status).toBe(201);
 const tr=booked.json.trial,path='/trials/'+tr.id;
 const group=await req('POST',path+'/group','admin',{group_link_sent:true,expected_updated_at:tr.updated_at});expect(group.status).toBe(200);
 await run('UPDATE trials SET starts_at=?1 WHERE id=?2',new Date(Date.now()-3600000).toISOString(),tr.id);
 const a=await req('POST',path+'/attendance','admin',{status:'attended',expected_updated_at:group.json.trial.updated_at});expect(a.status).toBe(200);
 const report=await req('POST',path+'/report','admin',{level_key:'beginner',plan:DD_PLAN,lessons_per_week:2,expected_updated_at:a.json.trial.updated_at});expect(report.status).toBe(200);
 const admin=await req('GET',path,'admin');expect(admin.status).toBe(200);expect(admin.json.trial.report.plan).toBe(DD_PLAN);expect(typeof admin.json.trial.group_link_sent_at).toBe('string');
 // No group_link URL exists in the current DTO; it is NOT tested. The positive
 // admin control above proves group_link_sent_at exists before testing redaction.
 const marketing=await req('GET',path,'marketing');expect(marketing.status).toBe(200);
 expect.soft(ddHidden(marketing.json.trial.report),'proposed report redaction').toBe(true);
 expect.soft(ddHidden(marketing.json.trial.group_link_sent_at),'proposed link metadata redaction').toBe(true);
},120000);
it.sequential('DD-O7.6 control: current shared login_attempts counter resets after successful primary authentication',async()=>{
 await fresh();const u=await ddSeedUser('admin',{totp:true}),key=await usernameKey(u.username),stamp=new Date().toISOString();
 // Current shared counter compatibility control only, not an approved MFA
 // policy. PROPOSAL / OPEN (owner unconfirmed): separate MFA counter and
 // cumulative ceiling are untested; replace this control when policy changes.
 await run('INSERT INTO login_attempts(id,key_hash,fail_count,first_fail_at,created_at,updated_at) VALUES(?1,?2,4,?3,?3,?3)',ulid(),key,stamp);
 const before=await sql('SELECT fail_count,locked_until FROM login_attempts WHERE key_hash=?1',key).first<{fail_count:number;locked_until:string|null}>();
 expect(before).toEqual({fail_count:4,locked_until:null});
 const r=await ddAuthSend('POST','/auth/login',{body:{username:u.username,password:DD_FAKE_PW}});
 expect(r.status).toBe(200);expect(r.json.next).toBe('totp');
 const after=await sql('SELECT fail_count,locked_until FROM login_attempts WHERE key_hash=?1',key).first<{fail_count:number;locked_until:string|null}>();
 expect(after,'existing shared counter is reset, not removed').toEqual({fail_count:0,locked_until:null});
},120000);
it.sequential('DD-O7.7a PROPOSAL / OPEN (owner unconfirmed): positive imported price mismatch has a distinct reason (Q9)',async()=>{
 const agreed_amount=4200;
 await fresh();await ddPrice();const teacher=await ddTeacher(),a=await ddChild('+12125550171'),b=await ddChild('+12125550172');
 const mismatch=await ddImport(a.childId,teacher,agreed_amount),missing=await ddImport(b.childId,teacher,4800,'pkg_m45_w2','20:00');
 // No proposed enum names or total number of reason keys are fixed here.
 expect(missing.reason_key,'missing list positive control').toBe('no_list_price');expect(typeof mismatch.reason_key).toBe('string');expect(mismatch.reason_key).not.toBe(missing.reason_key);
},120000);
it.sequential('DD-O7.7a-zero PROPOSAL / OPEN (owner unconfirmed): neutral zero/free import outcome control (Q9)',async()=>{
 await fresh();await ddPrice();const teacher_id=await ddTeacher(),{childId:child_id}=await ddChild('+12125550175');
 const session=await req('POST','/imports','admin',{});expect(session.status).toBe(201);
 const staged=await req('POST','/imports/'+session.json.id+'/subscriptions','admin',{row_number:1,cells:{child_id,teacher_id,package_id:'pkg_m30_w2',agreed_amount:0,currency:'USD',start_date:'2020-06-01',tz:CAIRO_TZ,schedules:ddSchedules()}});
 // Zero/free eligibility and any review flag or reason taxonomy are undecided.
 // Controlled rejection or successful preservation of zero are both allowed;
 // a crash, unexpected outcome, duplicate or silent amount substitution is not.
 if(staged.status!==202){
  expect([400,409,422],'controlled staging rejection').toContain(staged.status);
  expect(await ddCount('SELECT COUNT(*) AS n FROM subscriptions WHERE child_id=?1',child_id)).toBe(0);return;
 }
 expect(await runJobBatch(env,frt,staged.json.job_id)).toBe('done');
 const outcome=await sql('SELECT status FROM import_subscription_rows WHERE id=?1',staged.json.id).first<{status:string}>();
 const {results}=await sql('SELECT agreed_amount,source FROM subscriptions WHERE child_id=?1',child_id).all();
 expect(['succeeded','failed']).toContain(outcome?.status);
 if(outcome?.status==='succeeded')expect(results).toEqual([{agreed_amount:0,source:'import'}]);else expect(results).toEqual([]);
},120000);
it.sequential('DD-O7.7b PROPOSAL / OPEN (owner unconfirmed): new_hours counts new manual business, not source=import',async()=>{
 await fresh();const teacher=await ddTeacher(),a=await ddChild('+12125550173'),b=await ddChild('+12125550174');await ddImport(a.childId,teacher,4800);
 const stamp=new Date().toISOString();
 // Valid historical manual subscription fixture; hours reporting is subscription based.
 await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,source,status,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',4800,'USD','manual','active','2020-06-01','Africa/Cairo',?5,?5)",ulid(),b.childId,b.familyId,teacher,stamp);
 const r=await req('GET','/subscriptions/hours?month=2020-06','admin');expect(r.status).toBe(200);expect(r.json.closing_hours).toBe(8.67);
 expect(r.json.new_hours,'one manual 30-minute twice-weekly package only').toBe(4.33);
},120000);

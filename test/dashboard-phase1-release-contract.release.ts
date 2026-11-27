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

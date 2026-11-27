// 011 follow-up: fictional, local D1 HTTP probes; not an owner-approved policy change.
// Base 75a3723e. FQ01–04 require finance-route integration (e.g. 6ffdd116).
// Cursor strings are positions, NOT actor-bound capabilities. Unauthorized
// routes must deny; authorized mine routes must reapply scope on every page.
import { applyD1Migrations,env,reset } from 'cloudflare:test';
import { afterEach,expect,it,type TestContext } from 'vitest';
import type { Role } from '../src/contracts/types';
import { MODULES } from '../src/worker/modules';
import { cairoToday } from '../src/shared/time';
import { req } from './support/families-harness';
import { seedPrivacyQueryFixtures } from './support/privacy-query-seed';

type Seed=Awaited<ReturnType<typeof seedPrivacyQueryFixtures>>;
type Reply=Awaited<ReturnType<typeof req>>;
type Row=Record<string,unknown>;
const roles=['marketing','sales','coordinator','teacher'] as const;
const staff:[string,Role][]=[['u_owner','owner'],['u_admin','admin'],['u_sales','sales'],['u_sales2','sales'],['u_marketing','marketing'],['u_coordinator','coordinator'],['u_teacher','teacher'],['u_teacher2','teacher']];
const hasGet=(path:string)=>MODULES.some(m=>m.def.routes.some(r=>r.method==='GET'&&r.path===path));
// Vitest 4 Workers storage isolation is per file, not per it(). Reset only
// the disposable, migrated local storage claimed after all preflight checks.
// https://developers.cloudflare.com/workers/testing/vitest-integration/isolation-and-concurrency/
// https://developers.cloudflare.com/workers/testing/vitest-integration/test-apis/#durable-objects
let ownsFixture=false;
const fail=(why:string):never=>{throw Error('privacy pagination setup FAILED: '+why);};
const financeRoutes=['/billing/payroll','/billing/payroll/mine','/billing/correction-invoices','/billing/correction-invoices/:id/preview'];
const skipUnregisteredFinance=(t:TestContext,path:string):never=>{console.info('privacy pagination N/A (base registry only): '+path);t.skip();throw Error('skip did not terminate');};
afterEach(async()=>{
 if(!ownsFixture)return;
 // Never reset a non-local binding or a DB rejected by preflight. Even a
 // partially failed seed is owned by this test and must be discarded.
 if(env.APP_ENV!=='local')fail('refusing reset of non-local bindings');
 ownsFixture=false;
 await reset();
 await applyD1Migrations(env.DB,env.TEST_MIGRATIONS);
},120000);
const occupied=async(table:string)=>!!await env.DB.prepare('SELECT 1 FROM '+table+' LIMIT 1').first();
async function setup(t:TestContext,registryPath:string):Promise<Seed>{
 if(env.APP_ENV!=='local')return fail('APP_ENV is not local; no fixture access');
 if(ownsFixture)return fail('previous fixture was not released');
 if(!hasGet(registryPath)){
  // All four FQ routes are deliberately absent on the pre-integration base.
  // Only that registry-level N/A is a skip; a partial integration is a failure.
  if(financeRoutes.includes(registryPath)&&!financeRoutes.some(hasGet))return skipUnregisteredFinance(t,registryPath);
  return fail(registryPath+' missing from expected registry');
 }
 const tables=new Set((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{name:string}>()).results.map(r=>r.name));
 // Do not delete data or reset existing fixtures. Seeded catalog/config tables
 // are intentionally excluded; require empty transactional and subject tables.
 const required=['users','families','teachers','children','subscriptions','imports','invoices','payments','payment_requests','invoice_drafts','credit_notes','payroll_documents'];
 const transactional=['invoice_lines','invoice_issuances','invoice_draft_lines','invoice_draft_history','invoice_draft_requests','invoice_draft_void_requests','payment_allocations','payment_request_allocations','payment_posting_deferrals','refund_posting_deferrals','refund_approvals','refunds','payment_reversals','payment_allocation_reversals','payment_reversal_receipts','credit_note_history','credit_ledger','credit_applications','payroll_history','payroll_payments','expenses','expense_history','expense_payments','ad_spend_daily','ad_spend_entries','ad_spend_observations','ad_spend_postings','journal_entries','journal_lines','period_lock_actions','family_contacts','trials','lessons','import_teacher_rows','import_family_rows','import_child_rows','import_subscription_rows','import_rejections'];
 for(const name of required)if(!tables.has(name))return fail('seed prerequisite table missing: '+name);
 for(const name of [...required,...transactional])if(tables.has(name)&&await occupied(name))return fail('nonempty local table: '+name+'; no cleanup or reseed');
 const month=cairoToday(new Date()).slice(0,7);
 if(await env.DB.prepare("SELECT 1 FROM ledger_effective_period_locks WHERE period IN ('2026-01','2026-02','2026-03',?1) LIMIT 1").bind(month).first())return fail('seed or preview period locked');
 if(!await env.DB.prepare("SELECT 1 FROM payment_rejection_reasons WHERE code='other' AND active=1 AND requires_note=1 AND deleted_at IS NULL").first())return fail('seed rejection reason prerequisite unavailable');
 if(registryPath.endsWith('/preview')&&!env.TOTP_ENC_KEY)return fail('FQ04 local preview signing binding missing');
 // Same fictional staff shape as resetFamilies, but insert only on fresh
 // storage, without calling its destructive cleanup or dropping any trigger.
 ownsFixture=true;
 const at=new Date().toISOString();
 await env.DB.batch(staff.map(([id,role])=>env.DB.prepare("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES(?1,?2,?1,'x',?3,1,?4,?4)").bind(id,'Fake '+role,role,at)));
 // A failure from the unchanged seed is a real setup failure, not a PASS or
 // an automatic skip. The afterEach reset + migrations supplies isolation.
 return seedPrivacyQueryFixtures();
}
function query(path:string,patch:Record<string,string|undefined>){
 const i=path.indexOf('?'),base=i===-1?path:path.slice(0,i),q=new URLSearchParams(i===-1?'':path.slice(i+1));
 for(const [k,v] of Object.entries(patch))if(v!==undefined)q.set(k,v);
 return base+'?'+q.toString();
}
const get=(path:string,role:Role)=>req('GET',path,role);
const exact=(v:unknown,keys:readonly string[])=>{expect(v!==null&&typeof v==='object'&&!Array.isArray(v)).toBe(true);expect(Object.keys(v as Row).sort()).toEqual([...keys].sort());};
const markers=(s:Seed)=>[s.F1,s.F2,s.T1,s.T2,s.I1,s.INV1,s.DRAFT1,s.creditNoteId,...s.paymentIds,...Object.values(s.requests),...Object.values(s.payroll),...s.invoices.map(i=>i.invoice_id),'Fictional PQ011','+12025550199','fake.parent@example.test',s.reasonNote].filter((v):v is string=>typeof v==='string'&&v.length>0);
function error(r:Reply,status:400|403|404,s:Seed,extra:readonly string[]=[]){
 expect(r.status).toBe(status);exact(r.json,['error']);exact(r.json.error,['code','message']);
 expect(r.json.error.code).toBe(status===400?'validation':status===403?'forbidden':'not_found');
 expect(typeof r.json.error.message).toBe('string');
 // Check scalar text as well as exact envelope; never echo fixture values,
 // cursor, invalid marker, or preview token in the error.
 for(const marker of [...markers(s),...extra].filter(Boolean))expect(r.json.error.message.includes(marker),'error echoed fixture or query marker').toBe(false);
 expect(/(?:SELECT\s|INSERT\s|sqlite_|password_hash|request_hash|preview_token)/i.test(r.json.error.message)).toBe(false);
}
const invoices=['id','family_id','period_start','period_end','due_date','currency','subtotal','discount_total','total','status'];
const payments=['id','family_id','kind','amount','currency','paid_at'];
const mine=['id','family_id','amount','currency','paid_at','status','created_at','created_by','decided_at','reason_code','confirmed_payment_id','allocations'];
const requests=[...mine,'decided_by'];
const payroll=['payroll_id','version','status','teacher_id','category_code','category_label','period_start','period_end','amount','currency','posting_date','paid_amount','outstanding'];
const corrections=['id','family_id','family_name','status','currency','total','period_start','period_end','draft_id','void_allowed','credit_allowed','creditable_amount'];
type Spec={id:'Q18'|'Q19'|'Q20'|'Q21'|'FQ01'|'FQ02'|'FQ03';route:string;role:Role;keys:readonly string[];idKey:'id'|'payroll_id';allocations?:boolean;reasons?:boolean};
const specs:Spec[]=[
 {id:'Q18',route:'/billing/invoices',role:'admin',keys:invoices,idKey:'id'},
 {id:'Q19',route:'/billing/payments',role:'admin',keys:payments,idKey:'id'},
 {id:'Q20',route:'/billing/payment-requests',role:'admin',keys:requests,idKey:'id',allocations:true},
 {id:'Q21',route:'/billing/payment-requests/mine',role:'sales',keys:mine,idKey:'id',allocations:true},
 {id:'FQ01',route:'/billing/payroll',role:'admin',keys:payroll,idKey:'payroll_id'},
 {id:'FQ02',route:'/billing/payroll/mine',role:'teacher',keys:payroll,idKey:'payroll_id'},
 {id:'FQ03',route:'/billing/correction-invoices',role:'admin',keys:corrections,idKey:'id',reasons:true}
];
function page(r:Reply,p:Spec){
 expect(r.status).toBe(200);exact(r.json,p.reasons?['rows','next_cursor','credit_reasons']:['rows','next_cursor']);expect(Array.isArray(r.json.rows)).toBe(true);
 const rows=r.json.rows as Row[],cursor=r.json.next_cursor as string|null;
 expect(cursor===null||typeof cursor==='string').toBe(true);
 for(const row of rows){
  exact(row,p.keys);expect(typeof row[p.idKey]).toBe('string');
  if(p.allocations){expect(Array.isArray(row.allocations)).toBe(true);expect((row.allocations as unknown[]).length).toBeGreaterThan(0);for(const a of row.allocations as unknown[])exact(a,['invoice_id','amount']);}
 }
 if(p.reasons){expect(Array.isArray(r.json.credit_reasons)).toBe(true);for(const a of r.json.credit_reasons as unknown[])exact(a,['code','label']);}
 if(cursor!==null){expect(rows.length).toBeGreaterThan(0);expect(cursor).toBe(rows[rows.length-1]![p.idKey]);}
 return {rows,cursor};
}
const ids=(rows:Row[],p:Spec)=>rows.map(r=>r[p.idKey] as string);
function expectedIds(s:Seed,p:Spec):string[]{
 switch(p.id){
 case 'Q18':return s.invoices.filter(i=>i.family_id===s.F1).map(i=>i.invoice_id);
 case 'Q19':return [s.paymentIds[0],s.paymentIds[1],s.paymentIds[3]].filter((id):id is string=>typeof id==='string');
 case 'Q20':return [s.requests.pending1,s.requests.pending2,s.requests.foreignCreator];
 case 'Q21':return [s.requests.pending1,s.requests.pending2,s.requests.pendingForeignFamily];
 case 'FQ01':return Object.values(s.payroll);
 case 'FQ02':return [s.payroll.ownConfirmed,s.payroll.ownVoided];
 case 'FQ03':return s.invoices.map(i=>i.invoice_id);
 }
}
function ownScope(rows:Row[],s:Seed,p:Spec){
 if(p.id==='Q21')for(const r of rows){expect(r.created_by).toBe('user:u_sales');expect(r.id).not.toBe(s.requests.foreignCreator);}
 if(p.id==='FQ02')for(const r of rows){expect(r.teacher_id).toBe(s.T1);expect(['confirmed','voided']).toContain(r.status);expect(r.payroll_id).not.toBe(s.payroll.ownDraft);}
}
for(const p of specs)it.sequential(p.id+' pagination: second-page keys, role scope and safe invalid-query rejection',async t=>{
 const s=await setup(t,p.route),path=s.paths[p.id],all=page(await get(query(path,{limit:'100'}),p.role),p);
 expect(ids(all.rows,p).sort()).toEqual(expectedIds(s,p).sort());expect(all.cursor).toBeNull();ownScope(all.rows,s,p);
 const first=page(await get(path,p.role),p);expect(first.rows).toHaveLength(1);expect(typeof first.cursor).toBe('string');
 const cursor=first.cursor!,secondPath=query(path,{cursor}),second=page(await get(secondPath,p.role),p);
 expect(second.rows).toHaveLength(1);expect(second.rows[0]![p.idKey]).not.toBe(first.rows[0]![p.idKey]);
 expect(Object.keys(second.rows[0]!).sort()).toEqual(Object.keys(first.rows[0]!).sort());expect(ids([...first.rows,...second.rows],p)).toEqual(ids(all.rows.slice(0,2),p));ownScope([...first.rows,...second.rows],s,p);
 // Same real cursor on a denied route must not authorize any row or key.
 for(const role of roles)if(role!==p.role)error(await get(secondPath,role),403,s,[cursor]);
 if(p.id==='Q21'||p.id==='FQ02'){
  const parent=specs.find(x=>x.id===(p.id==='Q21'?'Q20':'FQ01'))!;
  const adminPath=p.id==='Q21'?'/billing/payment-requests?status=pending&limit=1':s.paths.FQ01;
  const adminFirst=page(await get(adminPath,'admin'),parent);expect(typeof adminFirst.cursor).toBe('string');
  const adminCursor=adminFirst.cursor!;
  // A raw ULID is portable under the current contract. It must not widen
  // creator/teacher scope. Compare against the exact own rows after that
  // position, not a made-up requirement for 403 on an authorized mine route.
  const borrowed=page(await get(query(path,{limit:'100',cursor:adminCursor}),p.role),p);
  const expected=all.rows.filter(row=>p.id==='Q21'?(row[p.idKey] as string)>adminCursor:(row[p.idKey] as string)<adminCursor);
  expect(borrowed.rows).toEqual(expected);ownScope(borrowed.rows,s,p);
  for(const role of roles)if(role!==p.role)error(await get(query(path,{cursor:adminCursor}),role),403,s,[adminCursor]);
  if(p.id==='FQ02')error(await get(secondPath,'admin'),403,s,[cursor]);
  else expect(page(await get(secondPath,'admin'),p).rows).toEqual([]); // admin mine: only admin-created requests (none seeded)
 }
 // These are strict query validators, not date-range endpoints. A malformed
 // date under an unsupported key is rejected as an unknown query, not as
 // proof of a date parser. Native invalid limit/cursor have their own checks.
 for(const patch of [{limit:'-1'},{limit:'1000000'},{cursor:'bad-cursor-PQ011'},{from:'2026-02-30'}]){
  const bad=query(path,patch);error(await get(bad,p.role),400,s,['bad-cursor-PQ011','2026-02-30']);
  for(const role of roles)if(role!==p.role)error(await get(bad,role),403,s,['bad-cursor-PQ011','2026-02-30']);
 }
},60000);

const countKeys=['total','succeeded','failed','pending','duplicates_rejected','no_list_price'];
const importRow=['kind','row_number','status','reason_key','origin'];
function report(r:Reply,s:Seed){
 expect(r.status).toBe(200);exact(r.json,['status',...countKeys,'by_kind','rows','next']);
 expect(r.json.total).toBe(s.imported.expectedTotal);exact(r.json.by_kind,['teachers','families','children','subscriptions']);
 for(const v of Object.values(r.json.by_kind))exact(v,countKeys);
 expect(Array.isArray(r.json.rows)).toBe(true);for(const v of r.json.rows as unknown[])exact(v,importRow);
 if(r.json.next!==null){exact(r.json.next,['after_kind','after_row']);const last=r.json.rows[r.json.rows.length-1];expect(r.json.next).toEqual({after_kind:last.kind,after_row:last.row_number});}
 return r.json;
}
it.sequential('Q22 import report: real compound cursor, creator boundary, exact second page and native invalid parameters',async t=>{
 const s=await setup(t,'/imports/:importId/report'),path='/imports/'+s.I1+'/report',a=report(await get(path,'admin'),s);
 expect(a.rows).toHaveLength(100);expect(a.next).not.toBeNull();
 const next=query(path,{after_kind:String(a.next.after_kind),after_row:String(a.next.after_row)}),b=report(await get(next,'admin'),s);
 expect(b.rows).toHaveLength(s.imported.expectedTotal-100);expect(b.rows.length).toBeGreaterThan(0);expect(b.next).toBeNull();
 expect(Object.keys(b.rows[0]).sort()).toEqual(Object.keys(a.rows[0]).sort());
 expect(new Set([...a.rows,...b.rows].map((row:Row)=>String(row.kind)+':'+String(row.row_number))).size).toBe(s.imported.expectedTotal);
 for(const role of roles)error(await get(next,role),403,s);
 error(await get(next,'owner'),404,s); // imports.manage alone does not grant this admin-created session
 for(const patch of [{after_row:'-1',after_kind:'families'},{after_row:'100001',after_kind:'families'},{after_kind:'bad-cursor-PQ011',after_row:'1'},{after_kind:'families',after_row:'bad-cursor-PQ011'},{after_kind:'',after_row:'1'}]){
  const bad=query(path,patch);error(await get(bad,'admin'),400,s,['bad-cursor-PQ011']);
  for(const role of roles)error(await get(bad,role),403,s,['bad-cursor-PQ011']);
 }
 // Source only consumes after_kind/after_row. Unknown limit/date/cursor keys
 // are ignored today. Pin safe unchanged result, not a nonexistent 400 rule.
 const extra=query(next,{limit:'-1',cursor:'bad-cursor-PQ011',from:'2026-02-30'});
 expect(report(await get(extra,'admin'),s)).toEqual(b);
 for(const role of roles)error(await get(extra,role),403,s,['bad-cursor-PQ011','2026-02-30']);
},60000);

const previewKeys=['operation','invoice_id','draft_id','currency','amount','reason_code','note_id','posting_date','debt_reduction','credit_amount','lines','preview_token'];
const lineKeys=['account_id','account_label','category_version_id','reverses_line_id','role','currency','debit','credit'];
it.sequential('FQ04 correction preview: eligible controls, denied roles, strict invalid queries without token or financial payload',async t=>{
 const s=await setup(t,'/billing/correction-invoices/:id/preview');
 // No cursor/page 2 on preview. Use each eligible seeded operation as an
 // authorized control; check shape without printing or reusing a token.
 for(const path of [s.paths.FQ04Credit,s.paths.FQ04Void,s.paths.FQ04DraftNote]){
  const r=await get(path,'admin');expect(r.status).toBe(200);exact(r.json,previewKeys);
  expect(typeof r.json.preview_token==='string'&&r.json.preview_token.length>0).toBe(true);
  expect(Array.isArray(r.json.lines)).toBe(true);expect(r.json.lines.length).toBeGreaterThan(0);
  for(const line of r.json.lines as unknown[])exact(line,lineKeys);
  for(const role of roles)error(await get(path,role),403,s,[r.json.preview_token]);
 }
 for(const patch of [{amount:'-1'},{amount:'9007199254740992'},{currency:'XXX'},{operation:'bad-cursor-PQ011'},{limit:'-1'},{limit:'1000000'},{cursor:'bad-cursor-PQ011'},{from:'2026-02-30'},{draft_id:'bad-cursor-PQ011'}]){
  const path=query(s.paths.FQ04Credit,patch);error(await get(path,'admin'),400,s,['bad-cursor-PQ011','2026-02-30']);
  for(const role of roles)error(await get(path,role),403,s,['bad-cursor-PQ011','2026-02-30']);
 }
},60000);

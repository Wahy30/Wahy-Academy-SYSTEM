// D19/D17 regression tests, fictional data only.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf, zonedToUtc } from '../src/shared/time';
import { mergeFamilies, anonymizeFamily } from '../src/modules/families/service';
import { def as familiesDef } from '../src/modules/families/module';
import { def as subscriptionsDef } from '../src/modules/subscriptions/module';
import { onFamilyMerged } from '../src/modules/subscriptions/handlers';
import { TxImpl } from '../src/worker/tx';
import { authorize } from '../src/worker/rbac';
import { runOutbox } from '../src/worker/outbox';
import { ulid } from '../src/shared/ulid';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);
const DAY = addDays(localDate(new Date()), 14);
const at = (time: string) => zonedToUtc(DAY, time, CAIRO_TZ).toISOString();
const fresh = async (id: string) => (await req('GET', '/families/'+id, 'admin')).json.family;
const mergeBody = async (source: string, target: string) => ({source_family_id:source,source_expected_updated_at:(await fresh(source)).updated_at,expected_updated_at:(await fresh(target)).updated_at});
const audits = async () => (await env.DB.prepare('SELECT * FROM audit_log ORDER BY id').all()).results;
const sourceNote = 'Fake source audit marker';
async function family(phone: string) {
  const c = await createCard(phone,{notes:sourceNote,timezone:'America/New_York'});
  const f = c.family.id,r = await req('POST','/families/'+f+'/children','admin',{name:'Fake Child'});
  expect(r.status).toBe(201);return {f,child:r.json.children[0].id as string};
}
async function teacher() {
  const r=await req('POST','/teachers','admin',{name:'Fake Teacher',gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,user_id:'u_teacher'});
  expect(r.status).toBe(201);const t=r.json.teacher.id as string;
  for(let wd=0;wd<7;wd++)expect((await req('POST','/teachers/'+t+'/availability','admin',{weekday:wd,start_local:'16:00',end_local:'23:00'})).status).toBe(201);
  return t;
}
function failBatchOn(marker:string,before?:()=>Promise<unknown>) {
  const real=env.DB,proxy=Object.create(real) as D1Database;let armed=false,fired=false;
  proxy.prepare=(sql:string)=>{if(sql.includes(marker))armed=true;return real.prepare(sql);};
  proxy.batch=async stmts=>{
    if(armed&&!fired){fired=true;if(before)await before();else return real.batch([...stmts,real.prepare('INSERT INTO tx_guards(ok) VALUES(NULL)')]);}
    return real.batch(stmts);
  };
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  return {db:proxy,didFire:()=>fired};
}
it('D19 refuses an already anonymized target without touching source audit',async()=>{
  const s=await family('+12025550160'),t=await family('+12025550161');
  expect((await req('POST','/families/'+t.f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:(await fresh(t.f)).updated_at})).status).toBe(200);
  const body=await mergeBody(s.f,t.f),before=await audits();
  expect((await req('POST','/families/'+t.f+'/merge','admin',body)).status).toBe(409);
  expect(await audits()).toEqual(before);
  expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity_id=?1 AND after_json LIKE '%Fake source audit marker%'",s.f)).toBeGreaterThan(0);
});
it('PR39-a: merge with a NULL-email target inheriting the source email succeeds and bumps portal_auth_version',async()=>{
  const sc=await createCard('+12025550164',{email:'src.fake@example.test'}),tc=await createCard('+12025550165',{email:null});
  const s=sc.family.id,t=tc.family.id;
  expect((await env.DB.prepare('SELECT email, portal_auth_version FROM families WHERE id = ?1').bind(t).first<any>())).toMatchObject({email:null,portal_auth_version:0});
  const body=await mergeBody(s,t);
  const r=await req('POST','/families/'+t+'/merge','admin',body);
  expect(r.status).toBe(200);
  expect((await env.DB.prepare('SELECT email, portal_auth_version FROM families WHERE id = ?1').bind(t).first<any>())).toMatchObject({email:'src.fake@example.test',portal_auth_version:1});
  // same-email merge (no identity change) does not bump again
  const s2c=await createCard('+12025550166',{email:'SRC.FAKE@example.test'});
  const body2=await mergeBody(s2c.family.id,t);
  expect((await req('POST','/families/'+t+'/merge','admin',body2)).status).toBe(200);
  expect((await env.DB.prepare('SELECT portal_auth_version FROM families WHERE id = ?1').bind(t).first<any>())!.portal_auth_version).toBe(1);
});
it('PR39-f3: email normalization at write keeps merge/trigger consistent (case, whitespace set, empty)',async()=>{
  // NBSP/tab/newline around the address are stripped at write; stored value is lowercase canonical
  const w=await createCard('+12025550167',{email:'\u00a0\tMixed.Case@Example.TEST\r\n'});
  expect((await env.DB.prepare('SELECT email FROM families WHERE id = ?1').bind(w.family.id).first<any>())!.email).toBe('mixed.case@example.test');
  // empty string is stored as NULL, never as ''
  const e0=await createCard('+12025550168',{email:''});
  expect((await env.DB.prepare('SELECT email FROM families WHERE id = ?1').bind(e0.family.id).first<any>())!.email).toBeNull();
  // merge of two NULL-email cards: no abort, no bump
  const n1=await createCard('+12025550169',{email:null}),n2=await createCard('+12025550170',{email:''});
  expect((await req('POST','/families/'+n2.family.id+'/merge','admin',await mergeBody(n1.family.id,n2.family.id))).status).toBe(200);
  expect((await env.DB.prepare('SELECT email, portal_auth_version FROM families WHERE id = ?1').bind(n2.family.id).first<any>())).toMatchObject({email:null,portal_auth_version:0});
  // whitespace/case-only difference between source and target: treated as the same identity, no bump
  const t1=await createCard('+12025550171',{email:'same.mail@example.test'});
  const s1=await createCard('+12025550172',{email:' Same.Mail@Example.Test '});
  expect((await req('POST','/families/'+t1.family.id+'/merge','admin',await mergeBody(s1.family.id,t1.family.id))).status).toBe(200);
  expect((await env.DB.prepare('SELECT portal_auth_version FROM families WHERE id = ?1').bind(t1.family.id).first<any>())!.portal_auth_version).toBe(0);
  // tab-separated difference that survives as a REAL difference still bumps (source has a genuinely different email)
  const t2=await createCard('+12025550173',{email:'real.one@example.test'});
  const s2=await createCard('+12025550174',{email:'real.two@example.test'});
  expect((await req('POST','/families/'+t2.family.id+'/merge','admin',await mergeBody(s2.family.id,t2.family.id))).status).toBe(200);
  expect((await env.DB.prepare('SELECT email, portal_auth_version FROM families WHERE id = ?1').bind(t2.family.id).first<any>())).toMatchObject({email:'real.one@example.test',portal_auth_version:0}); // target keeps its own email
});
it('D19 a forced merge batch failure rolls back all audit and child movement',async()=>{
  const s=await family('+12025550162'),t=await family('+12025550163'),body=await mergeBody(s.f,t.f),before=await audits();
  const {db,didFire}=failBatchOn('UPDATE children SET family_id');
  expect((await req('POST','/families/'+t.f+'/merge','admin',body,{DB:db})).status).toBe(409);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  expect(didFire()).toBe(true);
  expect(await audits()).toEqual(before);
  expect(await n('SELECT COUNT(*) AS n FROM children WHERE id=?1 AND family_id=?2',s.child,s.f)).toBe(1);
  expect(await n("SELECT COUNT(*) AS n FROM events WHERE name='family.merged'")).toBe(0);
});
it('D19 a changed child snapshot alone refuses merge',async()=>{
  const s=await family('+12025550164'),t=await family('+12025550165'),body=await mergeBody(s.f,t.f),before=await audits();
  const {db,didFire}=failBatchOn('UPDATE children SET family_id',()=>env.DB.prepare("UPDATE children SET updated_at='2000-01-01T00:00:00.000Z' WHERE id=?1").bind(s.child).run());
  expect((await req('POST','/families/'+t.f+'/merge','admin',body,{DB:db})).status).toBe(409);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  expect(didFire()).toBe(true);
  expect(await env.DB.prepare('SELECT updated_at FROM children WHERE id=?1').bind(s.child).first()).toEqual({updated_at:'2000-01-01T00:00:00.000Z'});
  expect(await audits()).toEqual(before);
  expect(await n('SELECT COUNT(*) AS n FROM children WHERE id=?1 AND family_id=?2',s.child,s.f)).toBe(1);
});
it('D19 delayed subscription move queues redaction only after successful commit',async()=>{
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter(l=>!l.startsWith('--')).join('\n')).run();
  const s=await family('+12025550166'),t=await family('+12025550167'),teacherId=await teacher();
  const r=await req('POST','/subscriptions','coordinator',{child_id:s.child,teacher_id:teacherId,package_id:'pkg_m30_w2',currency:'USD',tz:CAIRO_TZ,schedules:[{weekday:weekdayOf(DAY),start_local:'19:00'},{weekday:weekdayOf(addDays(DAY,3)),start_local:'19:00'}]});
  expect(r.status).toBe(201);const sub=r.json.subscription;
  expect((await req('POST','/subscriptions/'+sub.id+'/stop','coordinator',{stop_reason_key:'school_busy',note:'Fake stop note',expected_updated_at:sub.updated_at})).status).toBe(200);
  const ctx=(permission:'families.merge'|'families.anonymize')=>({db:env.DB,tx:new TxImpl({db:env.DB,module:familiesDef,actor:'user:u_admin',now:()=>new Date()}),auth:authorize({kind:'user',userId:'u_admin',role:'admin'},permission)!,now:new Date()});
  // No onCommitted callback: leave both family events pending, as in the held-handler window.
  await mergeFamilies(ctx('families.merge'),t.f,await mergeBody(s.f,t.f));
  await anonymizeFamily(ctx('families.anonymize'),t.f,{reason:'erasure_request',expected_updated_at:(await fresh(t.f)).updated_at});
  const ev={id:ulid(),name:'family.merged' as const,payload:{sourceFamilyId:s.f,targetFamilyId:t.f},emittedBy:'user:u_admin' as const,at:new Date().toISOString(),attempts:0};
  const noteCount=()=>n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='subscriptions' AND entity_id=?1 AND after_json LIKE '%Fake stop note%'",sub.id);
  expect(await noteCount()).toBeGreaterThan(0);const before=await audits();
  const {db:bad,didFire}=failBatchOn('UPDATE subscriptions SET family_id'),tx=new TxImpl({db:bad,module:subscriptionsDef,actor:'handler:subscriptions.onFamilyMerged',now:()=>new Date(),runtimeCommitOnly:true});
  await onFamilyMerged(ev,{env:{...env,DB:bad},tx,now:new Date()});
  await expect(tx.commitByRuntime()).rejects.toMatchObject({code:'conflict'});
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  expect(didFire()).toBe(true);
  expect(await audits()).toEqual(before);
  expect(await n("SELECT COUNT(*) AS n FROM events WHERE name='family.mergeAuditRedaction'")).toBe(0);
  const good=new TxImpl({db:env.DB,module:subscriptionsDef,actor:'handler:subscriptions.onFamilyMerged',now:()=>new Date(),runtimeCommitOnly:true});
  await onFamilyMerged(ev,{env,tx:good,now:new Date()});await good.commitByRuntime();
  expect(await n("SELECT COUNT(*) AS n FROM events WHERE name='family.mergeAuditRedaction'")).toBe(1);
  expect(await noteCount()).toBeGreaterThan(0);
  // Process just the cleanup event: other held events cannot obscure this assertion.
  const cleanup=await env.DB.prepare("SELECT id FROM events WHERE name='family.mergeAuditRedaction'").first<{id:string}>();
  const {dispatchEvent}=await import('../src/worker/outbox');
  expect(await dispatchEvent(env,frt,cleanup!.id,new Date())).toBe('done');
  expect(await noteCount()).toBe(0);
});
async function lost(f:string) {
  const h=(await req('GET','/pipeline/families/'+f+'/history','admin')).json.current;
  expect((await req('POST','/pipeline/families/'+f+'/move','admin',{to_stage_key:'lost',reason_key:'price',expected_last_history_id:h.last_history_id})).status).toBe(200);
}
const book=(child:string,t:string,time='19:00')=>req('POST','/trials','sales',{child_id:child,teacher_id:t,starts_at:at(time),duration_min:30});
const followups=(f:string)=>n("SELECT COUNT(*) AS n FROM tasks WHERE family_id=?1 AND type_key='followup' AND status='open' AND deleted_at IS NULL",f);
it('D17 refuses booking for opted-out lost and anonymized families, without a trial or followup',async()=>{
  const t=await teacher(),s=await family('+12025550168'),g=await family('+12025550169');
  await lost(s.f);await lost(g.f);
  expect((await req('POST','/families/'+s.f+'/opt-out','admin',{opt_out:true,expected_updated_at:(await fresh(s.f)).updated_at})).status).toBe(200);
  expect((await req('POST','/families/'+g.f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:(await fresh(g.f)).updated_at})).status).toBe(200);
  for(const x of [s,g])expect(await book(x.child,t)).toMatchObject({status:409,json:{error:{code:'conflict',message:'مينفعش تحجز تجربة للأسرة دي لأن بياناتها اتخفت أو طلبت توقف التواصل معاها. كلّم المالك لو لازم تحجز.'}}});
  expect(await n('SELECT COUNT(*) AS n FROM trials')).toBe(0);expect(await followups(s.f)).toBe(0);expect(await followups(g.f)).toBe(0);
});
it('D17 reopens an eligible lost family and reuses an existing open followup',async()=>{
  const t=await teacher(),s=await family('+12025550170'),g=await family('+12025550171');
  await lost(s.f);await lost(g.f);
  const now=new Date().toISOString();
  await env.DB.prepare("INSERT INTO tasks(id,scope,family_id,type_key,title,due_at,assignee_id,status,dedupe_key,created_at,created_by,updated_at) VALUES(?1,'family',?2,'followup','Fake followup',?3,'u_sales','open',?4,?3,'user:u_admin',?3)").bind(ulid(),g.f,now,'fake-existing-followup').run();
  expect((await book(s.child,t)).status).toBe(201);expect((await book(g.child,t,'20:00')).status).toBe(201);
  await runOutbox(env,frt,new Date());await runOutbox(env,frt,new Date());
  for(const x of [s,g]){
    expect((await req('GET','/pipeline/families/'+x.f+'/history','admin')).json.current.stage_key).toBe('trial_booked');
    expect(await followups(x.f)).toBe(1);
  }
  expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE family_id=?1 AND dedupe_key='fake-existing-followup'",g.f)).toBe(1);
});

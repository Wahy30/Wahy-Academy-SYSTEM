// AUD-010 — bounded overlap materialization and replacement/race controls; fictional data.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft,returnInvoiceToDraft } from '../src/modules/billing/invoice-lifecycle';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-11-15T12:00:00.000Z',now=new Date(at),timeout=120000;
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{
  return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};
}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
async function enable(...types:string[]){
  for(const source_type of types){const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');if(s.active===0)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});}
}
let phone=170;
async function family(){phone++;if(phone>199)throw Error('fictional phone range exhausted');return (await createCard('+1202555'+String(phone).padStart(4,'0'))).family.id;}
async function fixture(){
  const f=await family(),t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake QA Teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake QA Child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,at);
  return {f,sub};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
function body(f:Fixture,n=1000,start='2026-01-01',end='2026-02-01',discount=0){return {family_id:f.f,period_start:start,period_end:end,due_date:start,currency:'USD',discount:{mode:'amount',value:discount},lines:[{subscription_id:f.sub,currency:'USD',amount:n,discount:{mode:'amount',value:0}}]};}
const legacy=(f:string)=>stmt("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-01','USD',1,0,1,'open',?3,?3,'user:u_admin')",ulid(),f,at);
const snapshot=()=>Promise.all(['invoices','invoice_lines','invoice_issuances','invoice_drafts','invoice_draft_history','journal_entries','journal_lines','audit_log','events'].map(async table=>(await stmt('SELECT * FROM '+table+' ORDER BY id').all()).results));
function observeReads(match:(sql:string)=>boolean){
  const reads:{sql:string;size:number}[]=[],db=env.DB;
  function watch(s:D1PreparedStatement,sql:string):D1PreparedStatement{
    return new Proxy(s,{get(target,k){
      if(k==='bind')return (...args:unknown[])=>watch(target.bind(...args),sql);
      if(k==='all')return async()=>{const r=await target.all();reads.push({sql,size:r.results.length});return r;};
      const v=Reflect.get(target,k,target);return typeof v==='function'?v.bind(target):v;
    }});
  }
  const wrapped=new Proxy(db,{get(target,k){if(k==='prepare')return (sql:string)=>{const s=target.prepare(sql);return match(sql)?watch(s,sql):s;};const v=Reflect.get(target,k,target);return typeof v==='function'?v.bind(target):v;}});
  return {db:wrapped,reads};
}

const observedOverlaps=()=>observeReads(sql=>/SELECT\s+i\.id\s+FROM\s+invoices\s+i\s+WHERE/i.test(sql));
it('AUD-010 refuses 501 overlapping legacy invoices before expanding lineage checks; ordinary overlap and short replacements stay intact',async()=>{
  await resetFamilies();await enable('invoice','journal_reversal');
  const f=await fixture(),d=await createInvoiceDraft(ctx(),body(f));
  for(let start=0;start<500;start+=50)await env.DB.batch(Array.from({length:50},()=>legacy(f.f)));
  const before=await snapshot(),bounded=observedOverlaps();
  await expect(confirmInvoiceDraft(ctx(admin,bounded.db),{draft_id:d.draft_id})).rejects.toMatchObject({code:'conflict',message:'invoice period already issued'});
  expect(bounded.reads).toHaveLength(1);expect(bounded.reads[0]).toMatchObject({size:500});expect(bounded.reads[0]!.sql).toMatch(/LIMIT 501/i);expect(await snapshot()).toEqual(before);
  await legacy(f.f).run();const large=await snapshot(),over=observedOverlaps();
  await expect(confirmInvoiceDraft(ctx(admin,over.db),{draft_id:d.draft_id})).rejects.toMatchObject({code:'conflict',message:'invoice overlap review limit 500 exceeded'});
  expect(over.reads).toHaveLength(1);expect(over.reads[0]).toMatchObject({size:501});expect(over.reads[0]!.sql).toMatch(/LIMIT 501/i);expect(await snapshot()).toEqual(large);
  // Positive control: multiple exact returned ancestors remain valid and reconcile at confirmation.
  const g=await fixture();let draft=await createInvoiceDraft(ctx(),body(g)),issued=await confirmInvoiceDraft(ctx(),{draft_id:draft.draft_id});
  const old:string[]=[];
  for(let k=0;k<2;k++){
    old.push(issued.invoice_id);const returned=await returnInvoiceToDraft(ctx(),{draft_id:draft.draft_id,reason_code:'correction'});
    if(!returned.draft_id)throw Error('missing replacement draft');
    draft={draft_id:returned.draft_id};issued=await confirmInvoiceDraft(ctx(),draft);
  }
  expect(new Set([...old,issued.invoice_id]).size).toBe(3);
  expect(await stmt("SELECT COUNT(*) AS n FROM invoices WHERE family_id=?1 AND status='void'",g.f).first()).toEqual({n:2});
  expect(await stmt("SELECT COUNT(*) AS n FROM invoices WHERE family_id=?1 AND status='open'",g.f).first()).toEqual({n:1});
  // Commit-time overlap guard must still see new invoices outside the preflight ID set.
  const h=await fixture(),pending=await createInvoiceDraft(ctx(),body(h)),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let raced=false,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
  proxy.batch=async stmts=>{raced=true;await legacy(h.f).run();settled=await snapshot();return real.batch(stmts);};
  await expect(confirmInvoiceDraft(ctx(admin,proxy),pending)).rejects.toMatchObject({code:'conflict'});expect(raced).toBe(true);expect(await snapshot()).toEqual(settled);
},timeout);

// Phase H mutation triage. Fictional IDs, real D1 constraints; no corruption by disabling guards.
// reports:30 redundant for valid storage (journal_lines integer/minor-unit CHECKs, side CHECK,
// ledger_line_insert_guard; add() independently rejects unsafe operands). Aggregate overflow is NOT
// redundant and is already covered by billing-ledger-reports.test.ts (MAX_SAFE_INTEGER + 1).
// reports:51 and :76 redundant for valid storage: ledger_journal_insert_guard requires draft,
// ledger_journal_finalize_guard (0033) requires 2..20 lines, one currency and equal safe sums;
// ledger_line_insert_guard prevents late inserts, ledger_journal_lines_no_rewrite/no_delete/no_replace
// and ledger_journal_entries_no_delete/no_replace/finalize_guard prevent subsequent corruption.
// FK (entry_id,currency), ledger_accounts FK and ledger_ledger_accounts_no_delete preserve the
// report's inner joins; selection is by whole posted journal's date/currency, not individual lines.
// Phase A raw SQL tests already exercise these backing guards. Keep the defensive read checks.
// reports:73 is reachable (missing/draft ID); :82 is reachable (valid append-only history/allocations).
// checklist:12/:17 SQL COUNT(*) normally returns one nonnegative integer; :15 sum overflow is
// infeasible in pilot D1 volume, but not a schema invariant. Test malformed/overflow adapter results
// explicitly at the read boundary, not with corrupted rows or altered SQL views.
import { env } from 'cloudflare:test';
import { afterEach,beforeAll,beforeEach,describe,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { createExpense } from '../src/modules/billing/expenses';
import { confirmExpense,voidExpense } from '../src/modules/billing/expense-ledger';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { backfillLedgerSource,RECONCILIATION_VIEWS } from '../src/modules/billing/ledger-reconciliation';
import { readLedgerJournal } from '../src/modules/billing/ledger-reports';
import { ISSUE_COUNTS_SQL, readPeriodCloseChecklist } from '../src/modules/billing/ledger-close-checklist';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';

const at='2026-03-15T12:00:00.000Z',now=new Date(at),day='2026-03-15',owner:Principal={kind:'user',userId:'u_owner',role:'owner'};
function ctx(db=env.DB):Ctx{return {db,now,auth:authorize(owner,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:'user:u_owner',now:()=>now})};}
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const detail=(id:string)=>readLedgerJournal(ctx(),id);
const checklist=(db=env.DB)=>readPeriodCloseChecklist(ctx(db),{period:'2026-03',limit:10,after:null});
let expenseId:string|null=null,invoiceId:string|null=null,familyId:string|null=null,draftId:string|null=null;
const sources=new Map<string,{active:number;updated_at:string}>();
async function enable(source_type:string){
  const row=await env.DB.prepare('SELECT active,updated_at FROM financial_source_types WHERE code=?1').bind(source_type).first<{active:number;updated_at:string}>();
  if(!row)throw Error('missing source fixture');sources.set(source_type,row);
  await setFinancialSourceActive(ctx(),{source_type,active:true,expected_updated_at:row.updated_at});
}
// Workers Vitest v4 plugin isolates storage per file, not per test:
// https://developers.cloudflare.com/workers/testing/vitest-integration/isolation-and-concurrency/
// Explicit fixture cleanup and full trigger verification are required even when a test fails.
type TriggerDefinition={name:string;sql:string};
const triggerDefinitions=async()=>(await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' ORDER BY name").all<TriggerDefinition>()).results;
const sourceState=async()=>(await env.DB.prepare('SELECT code,active,updated_at FROM financial_source_types ORDER BY code').all()).results;
let baselineTriggers:TriggerDefinition[]=[],baselineSources:Awaited<ReturnType<typeof sourceState>>=[];
beforeAll(async()=>{baselineTriggers=await triggerDefinitions();baselineSources=await sourceState();expect(baselineTriggers.length).toBeGreaterThan(0);});
async function restoreAndVerifyTriggers(){
  const current=new Set((await triggerDefinitions()).map(t=>t.name)),missing=baselineTriggers.filter(t=>!current.has(t.name));
  if(missing.length)await env.DB.batch(missing.map(t=>env.DB.prepare(t.sql)));
  expect(await triggerDefinitions()).toEqual(baselineTriggers);
}
async function assertClean(){
  for(const table of ['journal_entries','journal_lines','expense_history','expenses','payment_allocations','payments','invoices'])expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM '+table).first()).toEqual({count:0});
  expect(await sourceState()).toEqual(baselineSources);
}
beforeEach(async()=>{
  expect(await triggerDefinitions()).toEqual(baselineTriggers);await assertClean();
  try{await resetFamilies();}finally{await restoreAndVerifyTriggers();}
});
afterEach(async()=>{
  // Teardown only: remove only our fixtures, restoring the original deletion guards atomically.
  const db=env.DB,guards=['billing_expense_history_no_delete','billing_expenses_no_delete','ledger_journal_lines_no_delete','ledger_journal_entries_no_delete'];
  try{if(expenseId!==null||invoiceId!==null||draftId!==null){
    const defs=await Promise.all(guards.map(name=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{sql:string}>()));
    if(defs.some(d=>!d?.sql))throw Error('missing test cleanup guard');
    const journalWhere='id=?1 OR source_id IN (?2,?3) OR reversal_of IN (SELECT journal_id FROM expense_history WHERE expense_id=?2 AND status=\'confirmed\')';
    await db.batch([...guards.map(n=>db.prepare('DROP TRIGGER '+n)),
      db.prepare('DELETE FROM expense_history WHERE expense_id=?1 AND status=\'voided\'').bind(expenseId),
      db.prepare('DELETE FROM journal_lines WHERE entry_id IN (SELECT id FROM journal_entries WHERE '+journalWhere+')').bind(draftId,expenseId,invoiceId),
      db.prepare('DELETE FROM journal_entries WHERE reversal_of IN (SELECT journal_id FROM expense_history WHERE expense_id=?1 AND status=\'confirmed\')').bind(expenseId),
      db.prepare('DELETE FROM expense_history WHERE expense_id=?1').bind(expenseId),
      db.prepare('DELETE FROM journal_entries WHERE id=?1 OR source_id IN (?2,?3)').bind(draftId,expenseId,invoiceId),
      db.prepare('DELETE FROM expenses WHERE id=?1').bind(expenseId),
      db.prepare('DELETE FROM payment_allocations WHERE invoice_id=?1').bind(invoiceId),
      db.prepare('DELETE FROM payments WHERE family_id=?1').bind(familyId),
      db.prepare('DELETE FROM invoices WHERE id=?1').bind(invoiceId),...defs.map(d=>db.prepare(d!.sql))]);
  }}finally{
    // The normal batch recreates guards atomically; finally also restores any missing guard
    // (including harness guards) and verifies the original SQL, even after a failed assertion/cleanup.
    try{for(const [code,row] of sources)await run('UPDATE financial_source_types SET active=?2,updated_at=?3 WHERE code=?1',code,row.active,row.updated_at);}
    finally{sources.clear();expenseId=invoiceId=familyId=draftId=null;await restoreAndVerifyTriggers();}
  }
  await assertClean();
});

// Fault injection only at the COUNT(*) result boundary; every other query uses real D1.
// No mutation of persisted data, views, SQL predicates or production functions.
function countFault(overrides:ReadonlyMap<string,unknown>){
  // الأداء خلّى العدّادات تمر في db.batch: الحقن بقى بيغطي المسارين (first و batch) بنفس الحراسة.
  const hits=new Set<string>(),db=env.DB,sqlOf=new WeakMap<object,string>();
  const wrapped=new Proxy(db,{get(target,key){
    if(key==='prepare')return (sql:string)=>{
      const stmt=target.prepare(sql);
      const out=!overrides.has(sql)?stmt:new Proxy(stmt,{get(s,k){
        if(k==='first')return async()=>{hits.add(sql);return overrides.get(sql);};
        const v=Reflect.get(s,k,s);return typeof v==='function'?v.bind(s):v;
      }});
      sqlOf.set(out as object,sql);return out;
    };
    if(key==='batch')return async(stmts:D1PreparedStatement[])=>{
      const res=await target.batch(stmts);
      return res.map((r,i)=>{
        const sql=sqlOf.get(stmts[i] as object);
        if(sql===undefined||!overrides.has(sql))return r;
        const v=overrides.get(sql);hits.add(sql);return {...r,results:Array.isArray(v)?v:[v]};
      });
    };
    const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;
  }});
  return {db:wrapped,hits};
}
const issueSql=ISSUE_COUNTS_SQL,draftSql="SELECT COUNT(*) AS count FROM journal_entries WHERE status='draft'";
describe('Phase H report hardening',()=>{
  it('rejects a valid unknown journal ID and an existing draft with the exact public conflict',async()=>{
    const missing=ulid();await expect(detail(missing)).rejects.toMatchObject({code:'conflict',message:'posted journal unavailable'});
    await enable('invoice');draftId=ulid();
    await run("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,'invoice',?2,'issue',?3,'USD','draft',?4,'user:u_owner',?4)",draftId,ulid(),day,at);
    await expect(detail(draftId)).rejects.toMatchObject({code:'conflict',message:'posted journal unavailable'});
  });
  it('accepts exactly 500 expense history rows and rejects 501 without weakening a DB guard',async()=>{
    await enable('expense');await enable('journal_reversal');
    const e=await createExpense(ctx(),{expense:{category_code:'software',currency:'USD',amount:100,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:null},idempotency_key:crypto.randomUUID()});expenseId=e.expense_id;
    // Valid sequential draft snapshots. Bounded batches stay below D1 statement limits.
    for(let start=2;start<=499;start+=20){
      const batch:D1PreparedStatement[]=[];
      for(let version=start;version<=Math.min(start+19,499);version++)batch.push(env.DB.prepare("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,created_at,created_by) VALUES(?1,?2,?3,'draft','software','USD',100,?4,'software_provider',?5,?6,'user:u_owner')").bind(ulid(),e.expense_id,version,day,version%2===0?'hosting_service':'software_subscription',at));
      await env.DB.batch(batch);
    }
    const adminP:Principal={kind:'user',userId:'u_admin',role:'admin'},adminCtx:Ctx={db:env.DB,now,auth:authorize(adminP,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:'user:u_admin',now:()=>now})};
    const c=await confirmExpense(adminCtx,{expense_id:e.expense_id,expected_version:499,deferral_reason:null}); // maker/checker: owner created and edited
    const confirmedJournal=c.journal_id;if(confirmedJournal===null)throw Error('confirmed expense has no journal');
    const before=await detail(confirmedJournal);expect(before.source.history).toHaveLength(500);expect(before.source.history[499]).toMatchObject({version:500,status:'confirmed'});expect(before.source.related).toEqual([]);
    const v=await voidExpense(ctx(),{expense_id:e.expense_id,expected_version:500,reason_code:'correction'});
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM expense_history WHERE expense_id=?1').bind(e.expense_id).first()).toEqual({count:501});
    const voidJournal=v.journal_id;if(voidJournal===null)throw Error('voided expense has no journal');
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // History list site, independent of related allocations (expense has no related list).
    await expect(detail(confirmedJournal)).rejects.toMatchObject({code:'conflict',message:'النتيجة كبيرة، اختار فترة أضيق'});
    await expect(detail(voidJournal)).rejects.toMatchObject({code:'conflict',message:'النتيجة كبيرة، اختار فترة أضيق'});
  },30000);
  it('accepts 500 distinct invoice allocations and rejects 501 related rows (no history overflow)',async()=>{
    await enable('invoice');familyId=(await createCard('+12125550186')).family.id;invoiceId=ulid();
    const f=familyId,i=invoiceId;
    // Valid legacy header-only invoice; payment postings remain disabled for this drill-down fixture.
    await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,'2026-03-01','2026-04-01',?3,'USD',501,0,501,'open',?4,?4,'user:u_owner')",i,f,day,at);
    const journal=await backfillLedgerSource(ctx(),{source_type:'invoice',source_id:i});
    async function addAllocations(from:number,to:number){
      for(let start=from;start<=to;start+=10){
        const stmts:D1PreparedStatement[]=[];
        for(let n=start;n<=Math.min(to,start+9);n++){
          const p=ulid(),hash=crypto.randomUUID().replace(/-/g,'').repeat(2),status=n===501?'paid':'partial';
          stmts.push(env.DB.prepare("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at,created_by) VALUES(?1,?2,'payment',1,'USD',?3,?4,?4,?3,?3,'user:u_owner')").bind(p,f,at,hash),
            env.DB.prepare("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,'USD',1,?4,?5,?5,'user:u_owner')").bind(ulid(),p,i,status,at),
            env.DB.prepare('UPDATE invoices SET status=?2,updated_at=?3 WHERE id=?1').bind(i,status,at));
        }
        await env.DB.batch(stmts);
      }
    }
    await addAllocations(1,500);const d=await detail(journal.journal_id);
    expect(d.source.history).toEqual([]);expect(d.source.related).toHaveLength(500);expect(d.source.related.every(r=>r['invoice_id']===i&&r['amount']===1)).toBe(true);
    await addAllocations(501,501);expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM payment_allocations WHERE invoice_id=?1').bind(i).first()).toEqual({count:501});
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // Related list site: the legacy header has no draft history, so the other list cannot cause rejection.
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM invoice_draft_history WHERE invoice_id=?1').bind(i).first()).toEqual({count:0});
    await expect(detail(journal.journal_id)).rejects.toMatchObject({code:'conflict',message:'النتيجة كبيرة، اختار فترة أضيق'});
  },30000);
  // عقد ٧ ديسمبر ٢٠٢٦: العدّادات بقت استعلام واحد مجمّع على reconciliation_issues بدل ١٣ استعلام view،
  // فالحقن بقى على نفس الاستعلام المجمّع (ISSUE_COUNTS_SQL) وبيرفض أي صف مش سليم.
  it.each([{value:null},{value:{count:-1}},{value:{count:0.5}},{value:{count:Number.MAX_SAFE_INTEGER+1}}])('rejects malformed reconciliation count %j',async ({value})=>{
    const fault=countFault(new Map([[issueSql,[value]]]));await expect(checklist(fault.db)).rejects.toMatchObject({code:'conflict',message:'reconciliation count unavailable'});expect(fault.hits.has(issueSql)).toBe(true);
  });
  it('rejects a sum overflow even when both individual issue counts are safe',async()=>{
    const fault=countFault(new Map([[issueSql,[{view:RECONCILIATION_VIEWS[0],count:Number.MAX_SAFE_INTEGER},{view:RECONCILIATION_VIEWS[1],count:1}]]]));
    await expect(checklist(fault.db)).rejects.toMatchObject({code:'conflict',message:'reconciliation count exceeds safe integer'});expect(fault.hits).toEqual(new Set([issueSql]));
  });
  it.each([{value:null},{value:{count:-1}},{value:{count:0.5}},{value:{count:Number.MAX_SAFE_INTEGER+1}}])('rejects malformed draft count %j',async ({value})=>{
    const fault=countFault(new Map([[draftSql,value]]));await expect(checklist(fault.db)).rejects.toMatchObject({code:'conflict',message:'draft journal count unavailable'});expect(fault.hits.has(draftSql)).toBe(true);
  });
  it('accepts actual empty COUNT(*) results, not a blanket rejection',async()=>{
    expect(await checklist()).toMatchObject({issue_count:0,draft_journal_count:0,ready:true,can_close:true});
  });
});

// AUD-013/014: deferred owner policy acceptance probes from 3642ef9. Fictional data only.
import { seedUsdEgpRate } from './support/fx';
import { env } from 'cloudflare:test';
import { beforeAll,expect,it } from 'vitest';
import { ApiError,type Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { createExpense,readExpenseDraft } from '../src/modules/billing/expenses';
import { confirmExpense,readExpense,voidExpense } from '../src/modules/billing/expense-ledger';
import { readLedgerJournal } from '../src/modules/billing/ledger-reports';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { resetFamilies } from './support/families-harness';
const at='2026-11-15T12:00:00.000Z',now=new Date(at),day='2026-11-15',timeout=120000;
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=admin):Ctx{return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
async function count(sql:string,...args:unknown[]){const r=await stmt(sql,...args).first<{n:number}>();if(!r||!Number.isSafeInteger(r.n))throw Error('invalid fixture count');return r.n;}
async function capture(f:()=>Promise<unknown>){try{await f();return null;}catch(e){return e;}}
function safeRefusal(e:unknown){if(e!==null&&!(e instanceof ApiError))throw e;return e instanceof ApiError&&['conflict','validation'].includes(e.code);}
const expenseFacts={category_code:'software',currency:'USD',amount:100,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:'internal_receipt'};
async function expense(){const e=await createExpense(ctx(),{expense:expenseFacts,idempotency_key:crypto.randomUUID()});return e.expense_id;}
let reasonExpense:string;
beforeAll(async()=>{
  await resetFamilies();await seedUsdEgpRate(env.DB);
  for(const source_type of ['expense','journal_reversal']){
    const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');
    if(!s.active)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});
  }
  reasonExpense=await expense();await confirmExpense(ctx(owner),{expense_id:reasonExpense,expected_version:1,deferral_reason:null});
},timeout);
it('AUD-013 and AUD-014 controls: valid correction, invalid syntax, authorized details and restricted projection',async()=>{
  const first=await expense();await confirmExpense(ctx(owner),{expense_id:first,expected_version:1,deferral_reason:null});
  const good=await voidExpense(ctx(),{expense_id:first,expected_version:2,reason_code:'correction'});if(!good.journal_id)throw Error('fixture reversal missing');
  const detail=await readLedgerJournal(ctx(),good.journal_id);expect(detail.source.history).toEqual(expect.arrayContaining([expect.objectContaining({reason_code:'correction'})]));
  const id=await expense(),c=await confirmExpense(ctx(owner),{expense_id:id,expected_version:1,deferral_reason:null});if(!c.journal_id)throw Error('fixture journal missing');
  await expect(voidExpense(ctx(),{expense_id:id,expected_version:2,reason_code:'not a code'})).rejects.toMatchObject({code:'validation'});
  expect((await readExpense(ctx(),id)).expense.description).toBe(expenseFacts.description);
  await expect(readExpenseDraft(ctx(sales),id)).rejects.toMatchObject({code:'forbidden'});
  const ledger=await readLedgerJournal(ctx(),c.journal_id);expect(JSON.stringify(ledger)).not.toContain(expenseFacts.description);expect(JSON.stringify(ledger)).not.toContain(expenseFacts.receipt_ref);
},timeout);
it('AUD-013 A20 policy gate: rejects a synthetic phone-like reason code',async()=>{
  const fake='2025550199',err=await capture(()=>voidExpense(ctx(),{expense_id:reasonExpense,expected_version:2,reason_code:fake}));
  expect.soft(safeRefusal(err),'unapproved numeric reason').toBe(true);
  expect(await count('SELECT COUNT(*) AS n FROM expense_history WHERE expense_id=?1 AND reason_code=?2',reasonExpense,fake),'AUD-013 numeric reason persisted').toBe(0);
},timeout);
it('AUD-014 P01 policy gate: refuses synthetic personal text before immutable storage',async()=>{
  // example.test is fictional; this is not a complete PII detector.
  const fake='fictional.person@example.test',err=await capture(()=>createExpense(ctx(),{expense:{...expenseFacts,description:fake},idempotency_key:crypto.randomUUID()}));
  expect.soft(safeRefusal(err),'P01 synthetic personal text must not enter history').toBe(true);
  expect(await count('SELECT COUNT(*) AS n FROM expense_history WHERE description=?1',fake),'AUD-014 synthetic personal text persisted').toBe(0);
},timeout);

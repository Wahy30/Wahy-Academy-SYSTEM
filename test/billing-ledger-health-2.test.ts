// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// LH-01/03/07: reuse the D1 CTE projection seam from billing-ledger-health.test.ts:23–44.
// Fictional rows only; execute the actual report SQL, never disable or edit database guards.
import { beforeAll,expect,it } from 'vitest';
import { env,resetFamilies,snapshot } from './support/accounting-review-2';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const path='/api/billing/ledger/health';
const unknown={unbalanced_journal_entries:null,payments_without_allocation:null,payments_with_excess_refunds:null,payments_with_currency_mismatched_refunds:null};
const journalOnly={...unknown,unbalanced_journal_entries:0},paymentOnly={...unknown,payments_without_allocation:0,payments_with_excess_refunds:0,payments_with_currency_mismatched_refunds:0};
type Counts={unbalanced_journal_entries:number|null;payments_without_allocation:number|null;payments_with_excess_refunds:number|null;payments_with_currency_mismatched_refunds:number|null};
type Model={journals:string;lines:string;payments?:string;allocations?:string;refunds?:string};
beforeAll(resetFamilies,120000);
async function check(model:Model,USD:Counts,EGP:Counts){
  const before=await snapshot(),real=env.DB;let queries=0;
  const cte=`WITH
    journal_entries(id,currency,status,reversal_of) AS (${model.journals}),
    journal_lines(entry_id,currency,debit,credit) AS (${model.lines}),
    payments(id,currency,kind,amount,deleted_at) AS (${model.payments??'SELECT NULL,NULL,NULL,NULL,NULL WHERE 0'}),
    payment_allocations(payment_id,currency,deleted_at) AS (${model.allocations??'SELECT NULL,NULL,NULL WHERE 0'}),
    refunds(id,payment_id,currency,amount,credit_lot_id) AS (${model.refunds??'SELECT NULL,NULL,NULL,NULL,NULL WHERE 0'}),
    refund_cancellation_receipts(refund_id) AS (SELECT NULL WHERE 0),
    credit_lot_restores(refund_id) AS (SELECT NULL WHERE 0) `;
  const db=new Proxy(real,{get(target,key){
    if(key==='prepare')return (sql:string)=>{
      if(sql.includes('FROM journal_entries')&&sql.includes('FROM payments')&&sql.includes('FROM refunds')){queries++;return target.prepare(cte+sql);}
      return target.prepare(sql);
    };
    const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;
  }});
  const res=await call(frt,'GET',path,{role:'admin',envOverride:{DB:db}});expect(res.status).toBe(200);
  expect(await res.json()).toEqual({by_currency:{USD,EGP}});
  expect(queries).toBe(1);expect(await snapshot()).toEqual(before);
}

it('LH-01: a USD journal with an extra balanced EGP subset is one USD issue, not a healthy journal or an EGP issue',async()=>{
  await check({
    journals:"VALUES ('mixed','USD','posted',NULL),('clean','EGP','posted',NULL)",
    lines:"VALUES ('mixed','USD',100,0),('mixed','USD',0,100),('mixed','EGP',10,0),('mixed','EGP',0,10),('clean','EGP',10,0),('clean','EGP',0,10)"
  },{...unknown,unbalanced_journal_entries:1},journalOnly);
});

it.each([{label:'balanced original and reversal',credit:100,count:0},{label:'net-zero pair of individually unbalanced journals',credit:90,count:2}])('LH-03: $label',async({credit,count})=>{
  // Reversal link and opposite lines are modeled, not created by the posting service.
  await check({
    journals:"VALUES ('original','USD','posted',NULL),('reversal','USD','posted','original')",
    lines:`VALUES ('original','USD',100,0),('original','USD',0,${credit}),('reversal','USD',0,100),('reversal','USD',${credit},0)`
  },{...unknown,unbalanced_journal_entries:count},unknown);
});

it.each(['USD','EGP'] as const)('LH-07: %s journal only and the other currency payment only preserve metric-specific unknowns',async currency=>{
  const other=currency==='USD'?'EGP':'USD';
  await check({
    journals:`VALUES ('journal','${currency}','posted',NULL)`,
    lines:`VALUES ('journal','${currency}',100,0),('journal','${currency}',0,100)`,
    payments:`VALUES ('payment','${other}','payment',100,NULL)`,
    allocations:`VALUES ('payment','${other}',NULL)`
  },currency==='USD'?journalOnly:paymentOnly,currency==='USD'?paymentOnly:journalOnly);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('LH-05: mismatch counts distinct live payments by payment currency, independently of excess and orphan refunds',async()=>{
  await check({
    journals:'SELECT NULL,NULL,NULL,NULL WHERE 0',lines:'SELECT NULL,NULL,NULL,NULL WHERE 0',
    payments:"VALUES ('usd','USD','payment',100,NULL),('usd-clean','USD','payment',100,NULL),('egp','EGP','payment',100,NULL),('deleted','EGP','payment',100,'deleted'),('legacy','EGP','refund',100,NULL)",
    allocations:"VALUES ('usd','USD',NULL),('usd-clean','USD',NULL),('egp','EGP',NULL)",
    refunds:"VALUES ('r1','usd','EGP',1,NULL),('r2','usd','EGP',2,NULL),('r3','usd','USD',60,NULL),('r4','usd','USD',50,NULL),('r5','usd-clean','USD',100,NULL),('r6','egp','USD',999,NULL),('r7','egp','EGP',90,NULL),('r8','deleted','USD',999,NULL),('r9','legacy','USD',999,NULL),('r10','orphan','USD',999,NULL)"
  },{...paymentOnly,payments_with_excess_refunds:1,payments_with_currency_mismatched_refunds:1},{...paymentOnly,payments_with_currency_mismatched_refunds:1});
});

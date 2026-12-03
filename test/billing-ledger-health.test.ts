// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional health checks; model impossible/corrupt facts in SQL CTEs, never disable production guards.
import { beforeAll,expect,it } from 'vitest';
import { env,resetFamilies,snapshot } from './support/accounting-review-2';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const path='/api/billing/ledger/health';
const unknown={unbalanced_journal_entries:null,payments_without_allocation:null,payments_with_excess_refunds:null,payments_with_currency_mismatched_refunds:null};
beforeAll(resetFamilies,120000);
it('ledger health is human owner/admin only and empty real D1 returns unknown, without writes',async()=>{
  const before=await snapshot();
  for(const role of ['owner','admin'] as const){
    const res=await call(frt,'GET',path,{role});expect(res.status).toBe(200);
    expect(await res.json()).toEqual({by_currency:{USD:unknown,EGP:unknown}});
  }
  expect((await call(frt,'GET',path)).status).toBe(401);
  for(const role of ['sales','marketing','teacher','coordinator'] as const)expect((await call(frt,'GET',path,{role})).status).toBe(403);
  expect((await call(frt,'GET',path,{token:'billing.recordPayment,billing.read'})).status).toBe(403);
  expect(await snapshot()).toEqual(before);
});

// Execute the real aggregate SQL in D1 against a fictional projection of historical/corrupt rows.
const model=`WITH
 journal_entries(id,currency,status) AS (VALUES ('j1','USD','posted'),('j2','USD','posted'),('j3','USD','posted'),('j4','USD','draft'),('j5','EGP','posted')),
 journal_lines(entry_id,currency,debit,credit) AS (VALUES ('j1','USD',100,0),('j1','USD',0,90),('j1','EGP',0,10),('j2','USD',90,0),('j2','USD',0,100),('j3','USD',100,0),('j3','USD',0,100),('j5','EGP',100,0),('j5','EGP',0,100)),
 payments(id,currency,kind,amount,deleted_at) AS (VALUES ('p1','USD','payment',100,NULL),('p2','USD','payment',100,NULL),('p3','USD','payment',100,NULL),('p4','USD','payment',100,'deleted'),('p5','USD','refund',100,NULL),('p6','EGP','payment',100,NULL)),
 payment_allocations(payment_id,currency,deleted_at) AS (VALUES ('p1','USD',NULL),('p2','EGP',NULL),('p3','USD','deleted'),('p6','EGP',NULL)),
 refunds(id,payment_id,currency,amount,credit_lot_id) AS (VALUES ('r1','p1','USD',60,NULL),('r2','p1','USD',50,NULL),('r3','p2','USD',100,NULL),('r4','p6','EGP',90,NULL),('r5','p6','USD',999,NULL)),
 refund_cancellation_receipts(refund_id) AS (VALUES ('none')),
 credit_lot_restores(refund_id) AS (VALUES ('none')) `;
it('counts per journal and per payment, separates currencies, excludes drafts/deleted rows and counts cumulative over-refunds',async()=>{
  const before=await snapshot(),real=env.DB;let queries=0;
  const db=new Proxy(real,{get(target,key){
    if(key==='prepare')return (sql:string)=>{
      if(sql.includes('FROM journal_entries')&&sql.includes('FROM payments')&&sql.includes('FROM refunds')){queries++;return target.prepare(model+sql);}
      return target.prepare(sql);
    };
    const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;
  }});
  const res=await call(frt,'GET',path,{role:'admin',envOverride:{DB:db}});expect(res.status).toBe(200);
  expect(await res.json()).toEqual({by_currency:{
    USD:{unbalanced_journal_entries:2,payments_without_allocation:2,payments_with_excess_refunds:1,payments_with_currency_mismatched_refunds:0},
    EGP:{unbalanced_journal_entries:0,payments_without_allocation:0,payments_with_excess_refunds:0,payments_with_currency_mismatched_refunds:1}
  }});
  expect(queries).toBe(1);expect(await snapshot()).toEqual(before);
});

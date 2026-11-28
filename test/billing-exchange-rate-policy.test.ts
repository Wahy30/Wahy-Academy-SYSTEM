// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// reviewed by ChatGPT only, not an independent human review
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import { env } from 'cloudflare:test';
import type { Principal } from '../src/contracts/api';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { createExchangeRate,readExchangeRates,readLatestExchangeRate,convertToCurrency } from '../src/modules/billing/exchange-rates';
import { resetFamilies } from './support/families-harness';
import { user,sctx,run,wipe,uuid,snapshotOf } from './support/finance-routes';
import { ROLES } from './support/finance-routes';
const now=new Date('2026-01-15T12:00:00.000Z');
const ctx=(role:'owner'|'admin'='admin')=>sctx(user(role),now);
const pair={from_currency:'USD',to_currency:'EGP'} as const;
const query=(effective_date:string)=>({...pair,effective_date});
const add=(day:string,rate_scaled:number)=>createExchangeRate(ctx(),{...query(day),rate_scaled,idempotency_key:uuid()});
const convert=(day:string,amount_minor:number)=>convertToCurrency(ctx(),{...query(day),amount_minor});
const snapshot=snapshotOf(['exchange_rates','invoices','payments','payment_allocations','credit_ledger']);
const cleanup=()=>wipe(['billing_exchange_rates_no_delete'],['exchange_rates']);
beforeEach(async()=>{await cleanup();await resetFamilies();});
afterEach(async()=>{await cleanup();});
describe('B26/Q12 proposed exchange rate policy',()=>{
  it('selects the latest eligible date for the explicit currency pair',async()=>{
    const first=await add('2026-01-01',2000000),second=await add('2026-01-10',3000000);
    await createExchangeRate(ctx(),{from_currency:'EGP',to_currency:'USD',effective_date:'2026-01-11',rate_scaled:500000,idempotency_key:uuid()});
    expect(await readLatestExchangeRate(ctx(),query('2026-01-01'))).toEqual(first);
    expect(await readLatestExchangeRate(ctx(),query('2026-01-09'))).toEqual(first);
    expect(await readLatestExchangeRate(ctx(),query('2026-01-10'))).toEqual(second);
    expect(await readLatestExchangeRate(ctx(),query('2026-01-15'))).toEqual(second);
    expect(await readExchangeRates(ctx(),query('2026-01-15'))).toEqual([]);
  });
  it('rejects missing rates instead of using future rates, inverses or zero',async()=>{
    await add('2026-01-10',2000000);
    const before=await snapshot();
    await expect(readLatestExchangeRate(ctx(),query('2026-01-09'))).rejects.toMatchObject({code:'conflict'});
    await expect(convert('2026-01-09',100)).rejects.toMatchObject({code:'conflict'});
    await expect(convert('2026-01-09',0)).rejects.toMatchObject({code:'conflict'});
    await expect(readLatestExchangeRate(ctx(),{from_currency:'EGP',to_currency:'USD',effective_date:'2026-01-15'})).rejects.toMatchObject({code:'conflict'});
    expect(await snapshot()).toEqual(before);
  });
  it('rounds exactly half up below, at and above the half-unit boundary',async()=>{
    const r=await add('2026-01-01',500000);
    expect(await convert('2026-01-01',1)).toEqual({amount_minor:1,currency:'EGP',exchange_rate_id:r.id});
    expect(await convert('2026-01-01',3)).toMatchObject({amount_minor:2});
    expect(await convert('2026-01-01',5)).toMatchObject({amount_minor:3});
    expect(await convert('2026-01-01',0)).toMatchObject({amount_minor:0});
    await add('2026-01-02',499999);
    expect(await convert('2026-01-02',1)).toMatchObject({amount_minor:0});
    await add('2026-01-03',500001);
    expect(await convert('2026-01-03',1)).toMatchObject({amount_minor:1});
  });
  it('corrects by appending a row even when both records share a timestamp',async()=>{
    const a=await add('2026-01-01',2000000);
    expect(await convert('2026-01-15',100)).toMatchObject({amount_minor:200,exchange_rate_id:a.id});
    const b=await add('2026-01-01',3000000);
    expect(a.created_at).toBe(b.created_at);
    expect(await readLatestExchangeRate(ctx(),query('2026-01-15'))).toEqual(b);
    expect(await convert('2026-01-15',100)).toMatchObject({amount_minor:300,exchange_rate_id:b.id});
    expect(await readExchangeRates(ctx(),query('2026-01-01'))).toEqual(expect.arrayContaining([a,b]));
    expect(await readExchangeRates(ctx(),query('2026-01-01'))).toHaveLength(2);
    await expect(run('UPDATE exchange_rates SET rate_scaled=1 WHERE id=?1',a.id)).rejects.toThrow(/billing_exchange_rate_immutable/);
  });
  it('uses exact integer arithmetic and rejects unsafe results or invalid inputs',async()=>{
    await add('2026-01-01',1000000);
    expect(await convert('2026-01-01',Number.MAX_SAFE_INTEGER)).toMatchObject({amount_minor:Number.MAX_SAFE_INTEGER});
    await add('2026-01-02',2000000);
    await expect(convert('2026-01-02',Number.MAX_SAFE_INTEGER)).rejects.toMatchObject({code:'conflict'});
    for(const n of [-1,0.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])await expect(convert('2026-01-01',n)).rejects.toMatchObject({code:'validation'});
    await expect(convertToCurrency(ctx(),{...query('2026-01-01'),to_currency:'USD',amount_minor:100})).rejects.toMatchObject({code:'validation'});
    await expect(convertToCurrency(ctx(),{...query('2026-01-01'),to_currency:'EUR',amount_minor:100})).rejects.toMatchObject({code:'validation'});
  });
  it('keeps lookup and conversion read-only and restricted to ledger actors',async()=>{
    await add('2026-01-01',2000000);
    const before=await snapshot(),wrong=()=>({...ctx(),tx:ctx('owner').tx});
    await expect(readLatestExchangeRate(wrong(),query('2026-01-15'))).rejects.toMatchObject({code:'forbidden'});
    await expect(convertToCurrency(wrong(),{...query('2026-01-15'),amount_minor:100})).rejects.toMatchObject({code:'forbidden'});
    await readLatestExchangeRate(ctx('owner'),query('2026-01-15'));
    await convert('2026-01-15',100);
    expect(await snapshot()).toEqual(before);
  });
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // reviewed by ChatGPT and Gemini only, not an independent human review
  it('FX-M01: exact near-limit fractional conversion, not floating-point multiplication',async()=>{
    const r=await add('2026-01-01',999998);
    expect(await convert('2026-01-01',9007199254740991)).toEqual({amount_minor:9007181240342482,currency:'EGP',exchange_rate_id:r.id});
  });
  it('FX-M02: conversion returns the requested destination, not hardcoded EGP',async()=>{
    const q={from_currency:'EGP',to_currency:'USD',effective_date:'2026-01-01'};
    const r=await createExchangeRate(ctx(),{...q,rate_scaled:500000,idempotency_key:uuid()});
    expect(await convertToCurrency(ctx(),{...q,amount_minor:3})).toEqual({amount_minor:2,currency:'USD',exchange_rate_id:r.id});
  });
  it('FX-M03: latest lookup and conversion enforce actor role, scope and active state',async()=>{
    await add('2026-01-01',2000000);const q=query('2026-01-15'),before=await snapshot();
    const denied=async(c:()=>ReturnType<typeof ctx>)=>{
      await expect(readLatestExchangeRate(c(),q)).rejects.toMatchObject({code:'forbidden'});
      await expect(convertToCurrency(c(),{...q,amount_minor:100})).rejects.toMatchObject({code:'forbidden'});
      expect(await snapshot()).toEqual(before);
    };
    const principals:Principal[]=[...ROLES.filter(r=>r!=='owner'&&r!=='admin').map(user),{kind:'service',tokenId:'fake_token',scopes:['billing.recordPayment']}];
    for(const p of principals)await denied(()=>({...ctx(),auth:{principal:p,permission:'billing.recordPayment',scope:'all'},tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`})}));
    await denied(()=>{const c=ctx();return {...c,auth:{...c.auth,scope:'own'}};});
    await run("UPDATE users SET active=0 WHERE id='u_admin'");
    try{await denied(()=>ctx());}finally{await run("UPDATE users SET active=1 WHERE id='u_admin'");}
  });
  it('FX-M04: effective date wins over append order, then latest correction wins',async()=>{
    const recent=await add('2026-01-10',3000000);await add('2026-01-01',2000000);
    expect(await readLatestExchangeRate(ctx(),query('2026-01-15'))).toEqual(recent);
    expect(await convert('2026-01-15',100)).toEqual({amount_minor:300,currency:'EGP',exchange_rate_id:recent.id});
    const corrected=await add('2026-01-10',4000000);
    expect(await readLatestExchangeRate(ctx(),query('2026-01-15'))).toEqual(corrected);
    expect(await convert('2026-01-15',100)).toEqual({amount_minor:400,currency:'EGP',exchange_rate_id:corrected.id});
  });
});

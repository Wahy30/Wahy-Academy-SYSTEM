// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// reviewed by ChatGPT only, not an independent human review
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import { createExchangeRate,readExchangeRates,readLatestExchangeRate,convertToCurrency } from '../src/modules/billing/exchange-rates';
import { resetFamilies } from './support/families-harness';
import { user,sctx,run,wipe,uuid,snapshotOf } from './support/finance-routes';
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
});

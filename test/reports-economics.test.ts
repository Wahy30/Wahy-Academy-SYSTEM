// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional integer arithmetic only; no DB, cohort, accounting or disclosure claim.
import { expect,it } from 'vitest';
import { ApiError } from '../src/contracts/api';
import { CURRENCIES,type Currency } from '../src/contracts/types';
import { costPerPaidConversion,roas,roi,paybackMonths,ltvToCac,cohortLtv,type EconomicsMoney,type EconomicsResult } from '../src/modules/reports/economics';

const m=(amountMinor:number|null,currency:Currency='USD'):EconomicsMoney=>({amountMinor,currency});
const ok=(value:number,currency:Currency='USD'):EconomicsResult=>({value,currency,reason:null});
const missing=(reason:'zero_denominator'|'missing_input',currency:Currency='USD'):EconomicsResult=>({value:null,currency,reason});
const MAX=Number.MAX_SAFE_INTEGER;
const counts=[costPerPaidConversion,cohortLtv] as const,ratios=[roas,roi,paybackMonths,ltvToCac] as const;
it.each(CURRENCIES)('returns currency-tagged minor units and scaled ratios for %s only',currency=>{
  expect(costPerPaidConversion(m(40000,currency),20)).toEqual(ok(2000,currency));
  expect(cohortLtv(m(90000,currency),20)).toEqual(ok(4500,currency));
  expect(roas(m(60000,currency),m(40000,currency))).toEqual(ok(15000,currency));
  expect(roi(m(60000,currency),m(40000,currency))).toEqual(ok(5000,currency));
  expect(paybackMonths(m(3000,currency),m(1200,currency))).toEqual(ok(3,currency));
  expect(ltvToCac(m(4500,currency),m(3000,currency))).toEqual(ok(15000,currency));
});
it('rounds once, half-up including signed ROI ties away from zero',()=>{
  for(const f of counts){expect(f(m(5),2)).toEqual(ok(3));expect(f(m(4),3)).toEqual(ok(1));}
  expect(paybackMonths(m(1),m(2))).toEqual(ok(1));
  expect(roas(m(1),m(32))).toEqual(ok(313));
  expect(ltvToCac(m(1),m(32))).toEqual(ok(313));
  expect(roi(m(33),m(32))).toEqual(ok(313));
  expect(roi(m(31),m(32))).toEqual(ok(-313));
  expect(roi(m(0),m(5))).toEqual(ok(-10000));
  expect(roi(m(99999),m(100000))).toEqual(ok(0));
  expect(Object.is(roi(m(99999),m(100000)).value,-0)).toBe(false);
});
it('distinguishes true zero, absent inputs and zero denominators',()=>{
  for(const f of counts){
    expect(f(m(0),1)).toEqual(ok(0));expect(f(m(1),0)).toEqual(missing('zero_denominator'));
    expect(f(m(null),1)).toEqual(missing('missing_input'));expect(f(m(1),null)).toEqual(missing('missing_input'));
    expect(f(m(null),0)).toEqual(missing('missing_input'));
  }
  for(const f of ratios){
    expect(f(m(0),m(0))).toEqual(missing('zero_denominator'));
    expect(f(m(null),m(1))).toEqual(missing('missing_input'));expect(f(m(1),m(null))).toEqual(missing('missing_input'));
    expect(f(m(null),m(0))).toEqual(missing('missing_input'));
  }
  for(const f of [roas,paybackMonths,ltvToCac])expect(f(m(-0),m(1))).toEqual(ok(0));
  expect(roi(m(1),m(1))).toEqual(ok(0));
});
it('uses exact arithmetic for large safe operands and rejects unsafe outputs',()=>{
  for(const f of counts)expect(f(m(MAX),2)).toEqual(ok(4503599627370496));
  expect(paybackMonths(m(MAX),m(2))).toEqual(ok(4503599627370496));
  expect(roas(m(MAX),m(MAX))).toEqual(ok(10000));expect(ltvToCac(m(MAX),m(MAX))).toEqual(ok(10000));
  expect(roi(m(MAX),m(MAX))).toEqual(ok(0));expect(roi(m(0),m(MAX))).toEqual(ok(-10000));
  for(const f of [roas,roi,ltvToCac])expect(()=>f(m(MAX),m(1))).toThrow('المبلغ خارج النطاق');
});
function rejectsAmount(fn:()=>unknown){
  try{fn();}catch(e){expect(e).toBeInstanceOf(ApiError);expect(e).toMatchObject({code:'conflict',message:'المبلغ خارج النطاق'});return;}
  throw new Error('expected amount validation failure');
}
it.each([-1,-0.5,0.5,NaN,Infinity,-Infinity,MAX+1])('rejects invalid input %s, even when another input is missing',bad=>{
  for(const f of counts){rejectsAmount(()=>f(m(bad),1));rejectsAmount(()=>f(m(1),bad));rejectsAmount(()=>f(m(null),bad));rejectsAmount(()=>f(m(bad),null));}
  for(const f of ratios){rejectsAmount(()=>f(m(bad),m(1)));rejectsAmount(()=>f(m(1),m(bad)));rejectsAmount(()=>f(m(null),m(bad)));rejectsAmount(()=>f(m(bad),m(null)));}
});
it('rejects currency mismatch before arithmetic or unavailable results',()=>{
  for(const f of ratios)for(const [a,b] of [[1,2],[null,0],[0,null]])expect(()=>f(m(a!,'USD'),m(b!,'EGP'))).toThrow('currency mismatch');
  const invalid=m(1,'EUR' as Currency);
  for(const f of counts)expect(()=>f(invalid,1)).toThrow('invalid currency');
  for(const f of ratios)expect(()=>f(invalid,invalid)).toThrow('invalid currency');
});

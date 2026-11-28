// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Arithmetic only: callers must establish complete, compatible cohort/source evidence and privacy/release gates.
// Money outputs are minor units; ROAS and LTV:CAC use 10,000 units per 1x, ROI uses signed basis points.
// Payback is rounded to whole months. No FX or cross-currency arithmetic.
import { ApiError } from '../../contracts/api';
import { CURRENCIES,type Currency,type Money } from '../../contracts/types';
import { moneyRatio } from './acquisition';

export type EconomicsMoney=Omit<Money,'amountMinor'>&{amountMinor:number|null};
export type EconomicsResult={value:number|null;currency:Currency;reason:null|'zero_denominator'|'missing_input'};
const BP=10000n;
const outOfRange=()=>new ApiError('conflict','المبلغ خارج النطاق');
function currencyOf(m:EconomicsMoney):Currency{
  if(!CURRENCIES.includes(m.currency))throw new ApiError('conflict','invalid currency');
  return m.currency;
}
function sameCurrency(a:EconomicsMoney,b:EconomicsMoney):Currency{
  const currency=currencyOf(a);
  if(currency!==currencyOf(b))throw new ApiError('conflict','currency mismatch');
  return currency;
}
// Reuse acquisition.ts validation even when another input is missing; null is the only missing sentinel.
function validate(n:number|null){moneyRatio(n,1);}
function unavailable(currency:Currency,n:number|null,d:number|null):EconomicsResult|null{
  validate(n);validate(d);
  if(n===null||d===null)return {value:null,currency,reason:'missing_input'};
  if(d===0)return {value:null,currency,reason:'zero_denominator'};
  return null;
}
function available(currency:Currency,value:number):EconomicsResult{return {value:value===0?0:value,currency,reason:null};}
function unitRatio(currency:Currency,n:number|null,d:number|null):EconomicsResult{
  const absent=unavailable(currency,n,d);if(absent)return absent;
  return available(currency,moneyRatio(n,d!)!);
}
// Scale exactly in BigInt. The remainder is always smaller than the safe denominator;
// reuse moneyRatio for final half-up rounding instead of duplicating its rounding rule.
function scaledRatio(n:bigint,d:number):number{
  const denominator=BigInt(d),magnitude=n<0n?-n:n;
  const rounded=magnitude/denominator+BigInt(moneyRatio(Number(magnitude%denominator),d)!);
  if(rounded>BigInt(Number.MAX_SAFE_INTEGER))throw outOfRange();
  return rounded===0n?0:(n<0n?-1:1)*Number(rounded);
}
function monetaryRatio(a:EconomicsMoney,b:EconomicsMoney,roiMode=false):EconomicsResult{
  const currency=sameCurrency(a,b),n=a.amountMinor,d=b.amountMinor,absent=unavailable(currency,n,d);
  if(absent)return absent;
  // Only ROI may be negative: signed integer bp, half-up on magnitude (ties away from zero).
  const numerator=BigInt(n!)-(roiMode?BigInt(d!):0n);
  return available(currency,scaledRatio(numerator*BP,d!));
}
export function costPerPaidConversion(spendMinor:EconomicsMoney,paidFamilies:number|null):EconomicsResult{
  return unitRatio(currencyOf(spendMinor),spendMinor.amountMinor,paidFamilies);
}
export function roas(revenueMinor:EconomicsMoney,spendMinor:EconomicsMoney):EconomicsResult{return monetaryRatio(revenueMinor,spendMinor);}
export function roi(revenueMinor:EconomicsMoney,spendMinor:EconomicsMoney):EconomicsResult{return monetaryRatio(revenueMinor,spendMinor,true);}
export function paybackMonths(cacMinor:EconomicsMoney,monthlyNetMinor:EconomicsMoney):EconomicsResult{
  return unitRatio(sameCurrency(cacMinor,monthlyNetMinor),cacMinor.amountMinor,monthlyNetMinor.amountMinor);
}
export function ltvToCac(ltvMinor:EconomicsMoney,cacMinor:EconomicsMoney):EconomicsResult{return monetaryRatio(ltvMinor,cacMinor);}
// Pilot task rejects negative inputs, including net receipts; signed LTV in REPORT_DESIGN.md:70,118 remains deferred.
export function cohortLtv(netReceiptsMinor:EconomicsMoney,eligibleFamilies:number|null):EconomicsResult{
  return unitRatio(currencyOf(netReceiptsMinor),netReceiptsMinor.amountMinor,eligibleFamilies);
}

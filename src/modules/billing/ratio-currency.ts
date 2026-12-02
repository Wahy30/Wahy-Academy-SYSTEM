// M38 (accountant decision Q16, relayed by the parent): reports stay per currency. For RATIO metrics only (CAC, margin, payback, LTV) amounts are
// expressed in USD: USD stays as is, EGP is converted at the effective rate (latest non-held USD to EGP rate on or before the metric day).
// The rate and its date are returned with the number so the screen shows them next to it. Source journals are never changed.
import { DIRECTION_BOUNDS } from './exchange-rates';
import { FX_RATE_SCALE } from './exchange-rates';
import { invalid,conflict } from './validation';
export interface RatioRate{rate_scaled:number;effective_date:string;source:string|null;status:string}
export interface RatioUsd{usd_minor:number;usd_part:number;egp_part:number;egp_as_usd:number;rate:RatioRate|null}
/** EGP minor units to USD minor units, rounded half up (BigInt: no precision loss). */
export function egpToUsd(egpMinor:number,rateScaled:number):number{
  if(!Number.isSafeInteger(egpMinor)||egpMinor<0)return invalid('invalid EGP amount');
  if(!Number.isSafeInteger(rateScaled)||rateScaled<=0)return invalid('invalid rate');
  // Codex P2: the exact BigInt quotient can exceed Number.MAX_SAFE_INTEGER; Number() would silently lose minor units.
  const r=BigInt(rateScaled),n=(BigInt(egpMinor)*BigInt(FX_RATE_SCALE)+r/2n)/r;
  if(n>BigInt(Number.MAX_SAFE_INTEGER))return invalid('converted amount too large');
  return Number(n);
}
export async function effectiveRate(db:D1Database,day:string):Promise<RatioRate|null>{
  // تدقيق ٣٠ M4: نفس الفشل المغلق — صف موروث خارج حدود الاتجاه ميتختارش لحساب جديد.
  return await db.prepare(`SELECT rate_scaled,effective_date,source,status FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND status<>'held' AND effective_date<=?1 AND rate_scaled BETWEEN ${DIRECTION_BOUNDS['USD:EGP']![0]} AND ${DIRECTION_BOUNDS['USD:EGP']![1]} ORDER BY effective_date DESC,id DESC LIMIT 1`).bind(day).first<RatioRate>();
}
/** Combines per-currency totals into one USD figure for a ratio. Without an EGP amount no rate is needed. With one and no rate: conflict (never guess a rate). */
export async function ratioUsd(db:D1Database,totals:{USD:number;EGP:number},day:string):Promise<RatioUsd>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return invalid('invalid day');
  if(totals.EGP===0)return {usd_minor:totals.USD,usd_part:totals.USD,egp_part:0,egp_as_usd:0,rate:null};
  const rate=await effectiveRate(db,day);
  if(!rate)return conflict('no USD to EGP rate on or before this day; record the rate first');
  const conv=egpToUsd(totals.EGP,rate.rate_scaled);
  const combined=totals.USD+conv;
  if(!Number.isSafeInteger(combined))return invalid('combined USD total too large');
  return {usd_minor:combined,usd_part:totals.USD,egp_part:totals.EGP,egp_as_usd:conv,rate};
}
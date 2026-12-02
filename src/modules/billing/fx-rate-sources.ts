// M42/M43: automatic USD→EGP rate, pure parts. A FIXED, code-reviewed list of adapters (no user-entered URLs) and the validation rules.
// Rate is scaled by 1e6 like exchange_rates.rate_scaled. Nothing here touches the DB or the network.
export const FX_SCALE=1_000_000;
export const FX_MIN=5,FX_MAX=500;
export const AGREE_PCT=1,JUMP_PCT=3,STALE_DAYS=5;
export interface FxSource{code:string;label:string;url:string;attribution?:{text:string;url:string};parse:(body:unknown)=>number|null;
/** The payload's own rate date (YYYY-MM-DD), or null when absent/unparseable - Codex #25: never accept a rate whose date we cannot verify. */
date:(body:unknown)=>string|null}
const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
const obj=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
export const FX_SOURCES:readonly FxSource[]=Object.freeze([
  {code:'open_er_api',label:'ExchangeRate-API (open.er-api.com)',url:'https://open.er-api.com/v6/latest/USD',attribution:{text:'Rates By Exchange Rate API',url:'https://www.exchangerate-api.com'},
    parse:b=>{const o=obj(b);if(!o||o.result!=='success')return null;return num(obj(o.rates)?.EGP);},
    date:b=>{const t=num(obj(b)?.time_last_update_unix);return t?new Date(t*1000).toISOString().slice(0,10):null;}},
  {code:'fawaz_jsdelivr',label:'fawazahmed0 currency-api (jsDelivr)',url:'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
    parse:b=>num(obj(obj(b)?.usd)?.egp),date:b=>{const d=obj(b)?.date;return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)?d:null;}},
  {code:'fawaz_pages',label:'fawazahmed0 currency-api (Pages mirror)',url:'https://latest.currency-api.pages.dev/v1/currencies/usd.json',
    parse:b=>num(obj(obj(b)?.usd)?.egp),date:b=>{const d=obj(b)?.date;return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)?d:null;}},
]);
/** Valid market rate → scaled integer, or null. Rejects zero, negative, non-numeric and anything outside 5–500. */
export function scaleRate(v:unknown):number|null{
  if(typeof v!=='number'||!Number.isFinite(v)||v<=0||v<FX_MIN||v>FX_MAX)return null;
  const n=Math.round(v*FX_SCALE);return Number.isSafeInteger(n)&&n>0?n:null;
}
export const pctDiff=(a:number,b:number)=>Math.abs(a-b)*100/Math.min(a,b);
export type FxDecision=
 |{status:'accepted';rate_scaled:number;sources:string[]}
 |{status:'held';reason:'no_valid_source'|'sources_disagree'|'jump_over_3pct_needs_owner';alert:boolean};
/**
 * Decide from the valid per-source rates: one valid source is accepted only if a backup agrees, so two sources must agree within 1%
 * (primary wins). Disagreement or no valid source holds the rate and alerts. A jump of more than 3% from the last rate is held until the owner confirms.
 */
export function decideRate(valid:{code:string;rate_scaled:number}[],last:number|null):FxDecision{
  if(valid.length<2)return {status:'held',reason:'no_valid_source',alert:true};
  const [a,...rest]=valid,b=rest.find(x=>pctDiff(a!.rate_scaled,x.rate_scaled)<=AGREE_PCT);
  if(!b)return {status:'held',reason:'sources_disagree',alert:true};
  if(last!==null&&Math.abs(a!.rate_scaled-last)*100/last>JUMP_PCT)return {status:'held',reason:'jump_over_3pct_needs_owner',alert:true};
  return {status:'accepted',rate_scaled:a!.rate_scaled,sources:[a!.code,b.code]};
}
/** Stale when the newest rate is more than 5 days older than today (YYYY-MM-DD, Cairo). */
export function isStale(lastDate:string|null,today:string):boolean{
  if(!lastDate)return true;
  const d=(Date.parse(today+'T00:00:00Z')-Date.parse(lastDate+'T00:00:00Z'))/86_400_000;
  return !Number.isFinite(d)||d>STALE_DAYS;
}
/** A rate dated in the future is rejected. */
export const isFutureDate=(d:string,today:string)=>d>today;

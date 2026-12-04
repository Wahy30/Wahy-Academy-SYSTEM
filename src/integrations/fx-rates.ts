// M43: the only place that reaches the public FX rate sources (CLAUDE.md: external services live in src/integrations). Fixed list, no user URLs.
import { FX_SOURCES,isFutureDate,isStale,scaleRate,type FxSource } from '../modules/billing/fx-rate-sources';
export interface FxFetchResult{code:string;ok:boolean;rate_scaled:number|null;error?:string}
export async function fetchOne(s:FxSource,today:string,timeoutMs=8000):Promise<FxFetchResult>{
  try{
    const r=await fetch(s.url,{signal:AbortSignal.timeout(timeoutMs),headers:{accept:'application/json'}});
    if(!r.ok)return {code:s.code,ok:false,rate_scaled:null,error:'http_'+r.status};
    const body=await r.json(),n=scaleRate(s.parse(body));
    if(n===null)return {code:s.code,ok:false,rate_scaled:null,error:'invalid_rate'};
    // Codex #25: validate the payload's own rate date before accepting the rate as fresh.
    const d=s.date(body);
    if(d===null)return {code:s.code,ok:false,rate_scaled:null,error:'unknown_date'};
    if(isFutureDate(d,today))return {code:s.code,ok:false,rate_scaled:null,error:'future_payload'};
    if(isStale(d,today))return {code:s.code,ok:false,rate_scaled:null,error:'stale_payload'};
    return {code:s.code,ok:true,rate_scaled:n};
  }catch{return {code:s.code,ok:false,rate_scaled:null,error:'unreachable'};}
}
/** All sources in the fixed order; sources run in parallel (a few subrequests, well under the 50 limit). today = Cairo YYYY-MM-DD. */
export const fetchAllRates=(today:string,list:readonly FxSource[]=FX_SOURCES)=>Promise.all(list.map(s=>fetchOne(s,today)));

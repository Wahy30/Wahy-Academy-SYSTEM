// M43: the only place that reaches the public FX rate sources (CLAUDE.md: external services live in src/integrations). Fixed list, no user URLs.
import { FX_SOURCES,scaleRate,type FxSource } from '../modules/billing/fx-rate-sources';
export interface FxFetchResult{code:string;ok:boolean;rate_scaled:number|null;error?:string}
export async function fetchOne(s:FxSource,timeoutMs=8000):Promise<FxFetchResult>{
  try{
    const r=await fetch(s.url,{signal:AbortSignal.timeout(timeoutMs),headers:{accept:'application/json'}});
    if(!r.ok)return {code:s.code,ok:false,rate_scaled:null,error:'http_'+r.status};
    const n=scaleRate(s.parse(await r.json()));
    return n===null?{code:s.code,ok:false,rate_scaled:null,error:'invalid_rate'}:{code:s.code,ok:true,rate_scaled:n};
  }catch{return {code:s.code,ok:false,rate_scaled:null,error:'unreachable'};}
}
/** All sources in the fixed order; sources run in parallel (a few subrequests, well under the 50 limit). */
export const fetchAllRates=(list:readonly FxSource[]=FX_SOURCES)=>Promise.all(list.map(s=>fetchOne(s)));

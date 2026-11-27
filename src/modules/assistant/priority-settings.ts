import { ApiError } from '../../contracts/api';
import { DEFAULT_PRIORITY_POLICY,priorityPolicy } from './priority-policy';
// Agreed by engineer and ChatGPT, unconfirmed by owner. Core alone writes settings.
export const PRIORITY_SETTINGS={enabled:'assistant.priority_enabled',initial:'assistant.priority_initial_score',warm:'assistant.priority_warm_threshold',hot:'assistant.priority_hot_threshold',weights:'assistant.priority_signal_weights',limit:'assistant.priority_daily_limit',validity:'assistant.priority_validity_days',retention:'assistant.priority_retention_days',reviewers:'assistant.priority_review_roles'} as const;
export const PRIORITY_DAILY_MAX=200,PRIORITY_REVISION_MAX=100;
export type PriorityRaw=Record<keyof typeof PRIORITY_SETTINGS,string|null>;
type Reviewer='owner'|'admin';
const REVIEWERS=['owner','admin'] as const;
const invalid=():never=>{throw new ApiError('conflict','priority configuration unavailable');};
function value(raw:string|null,fallback:unknown):unknown{if(raw===null)return fallback;try{return JSON.parse(raw);}catch{return invalid();}}
function integer(v:unknown,min:number,max:number):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)return invalid();return v;}
function reviewers(v:unknown):readonly Reviewer[]{
 if(!Array.isArray(v)||!v.length||v.length>REVIEWERS.length||v.some(x=>!REVIEWERS.includes(x as Reviewer))||new Set(v).size!==v.length)return invalid();
 return v as Reviewer[];
}
export function priorityConfig(raw:PriorityRaw){
 const enabled=value(raw.enabled,false),validity=integer(value(raw.validity,7),1,30),retention=integer(value(raw.retention,90),1,365);
 if(typeof enabled!=='boolean'||validity>retention)return invalid();
 const defaults=DEFAULT_PRIORITY_POLICY;
 let policy:ReturnType<typeof priorityPolicy>;
 try{policy=priorityPolicy({initial:value(raw.initial,defaults.initial),warm:value(raw.warm,defaults.warm),hot:value(raw.hot,defaults.hot),weights:value(raw.weights,defaults.weights)});}catch{return invalid();}
 return {enabled,policy,policyJson:JSON.stringify(policy),limit:integer(value(raw.limit,50),1,PRIORITY_DAILY_MAX),validity,retention,reviewers:reviewers(value(raw.reviewers,REVIEWERS))};
}

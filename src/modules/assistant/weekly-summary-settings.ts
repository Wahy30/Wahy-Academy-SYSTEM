import { ApiError } from '../../contracts/api';
import { LANGUAGES,type Language } from './draft-engine';
import { WEEKLY_MIN,WEEKLY_MIN_MAX } from './weekly-summary-policy';
import type { WeekStart } from './weekly-summary-fixtures';
// Agreed by engineer and ChatGPT, unconfirmed by owner. Core alone writes settings.
export const WEEKLY_SETTINGS={enabled:'assistant.weekly_enabled',floor:'assistant.weekly_min_group_size',limit:'assistant.weekly_daily_limit',retention:'assistant.weekly_retention_days',weekStart:'assistant.weekly_start_day',reviewers:'assistant.weekly_review_roles',languages:'assistant.weekly_languages'} as const;
export const WEEKLY_DAILY_MAX=50,WEEKLY_REVISION_MAX=100;
export type WeeklyRaw=Record<keyof typeof WEEKLY_SETTINGS,string|null>;
type Reviewer='owner'|'admin';
const REVIEWERS=['owner','admin'] as const;
const invalid=():never=>{throw new ApiError('conflict','weekly configuration unavailable');};
function value(raw:string|null,fallback:unknown):unknown{if(raw===null)return fallback;try{return JSON.parse(raw);}catch{return invalid();}}
function integer(v:unknown,min:number,max:number):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)return invalid();return v;}
function subset<T extends string>(v:unknown,allowed:readonly T[]):readonly T[]{
 if(!Array.isArray(v)||v.length<1||v.length>allowed.length||v.some(x=>!allowed.includes(x as T))||new Set(v).size!==v.length)return invalid();
 return v as T[];
}
export function weeklyConfig(raw:WeeklyRaw){
 const enabled=value(raw.enabled,false),weekStart=value(raw.weekStart,'monday');
 if(typeof enabled!=='boolean'||(weekStart!=='monday'&&weekStart!=='sunday'))return invalid();
 return {enabled,weekStart:weekStart as WeekStart,floor:integer(value(raw.floor,WEEKLY_MIN),WEEKLY_MIN,WEEKLY_MIN_MAX),limit:integer(value(raw.limit,10),1,WEEKLY_DAILY_MAX),retention:integer(value(raw.retention,90),1,365),reviewers:subset<Reviewer>(value(raw.reviewers,REVIEWERS),REVIEWERS),languages:subset<Language>(value(raw.languages,LANGUAGES),LANGUAGES)};
}

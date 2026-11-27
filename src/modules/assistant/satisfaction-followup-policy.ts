import { ApiError } from '../../contracts/api';
import { addDays,cairoToday,isIsoDate } from '../../shared/time';
export const SATISFACTION_SETTINGS={enabled:'assistant.satisfaction_followup_enabled',days:'assistant.satisfaction_followup_days'} as const;
export type SatisfactionRaw=Record<keyof typeof SATISFACTION_SETTINGS,string|null>;
export const invalid=():never=>{throw new ApiError('validation','invalid satisfaction followup input');};
export const conflict=():never=>{throw new ApiError('conflict','satisfaction followup changed or unavailable');};
export const forbidden=():never=>{throw new ApiError('forbidden','satisfaction followup access denied');};
export function exact(input:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!input||typeof input!=='object'||Array.isArray(input)||(Object.getPrototypeOf(input)!==Object.prototype&&Object.getPrototypeOf(input)!==null))return invalid();
 const actual=Reflect.ownKeys(input);if(actual.length!==keys.length||actual.some(k=>typeof k!=='string'||!keys.includes(k)||!('value' in Object.getOwnPropertyDescriptor(input,k)!)))return invalid();return input as Record<string,unknown>;
}
function daysOf(v:unknown){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<7||v>30)return invalid();return v;}
export function satisfactionConfig(raw:SatisfactionRaw){try{const enabled:unknown=raw.enabled===null?false:JSON.parse(raw.enabled);if(typeof enabled!=='boolean')return conflict();return {enabled,days:daysOf(raw.days===null?14:JSON.parse(raw.days))};}catch{return conflict();}}
export type SubscriptionPeriod={startDate:string;endDate:string|null;status:'active'|'paused'|'stopped'};
export function assessSatisfaction(rootStart:string,current:SubscriptionPeriod,now:Date,days:number){
 if(!Number.isFinite(now.getTime())||!isIsoDate(rootStart)||!isIsoDate(current.startDate)||rootStart>current.startDate||current.endDate!==null&&(!isIsoDate(current.endDate)||current.endDate<current.startDate)||!['active','paused','stopped'].includes(current.status))return invalid();
 const today=cairoToday(now),due=addDays(rootStart,daysOf(days));if(!isIsoDate(today)||!isIsoDate(due))return invalid();
 const active=current.status==='active'&&current.startDate<=today&&(current.endDate===null||today<current.endDate);
 return {today,due,active,eligible:active&&today>=due};
}

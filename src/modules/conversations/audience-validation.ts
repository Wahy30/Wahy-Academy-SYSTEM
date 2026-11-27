import { ApiError } from '../../contracts/api';
import { STAGE_KEYS } from '../../contracts/types';
import { SOURCE_KEYS } from '../families/keys';
export const invalid=(s:string):never=>{throw new ApiError('validation',s);};
export const conflict=(s:string):never=>{throw new ApiError('conflict',s);};
export const forbidden=():never=>{throw new ApiError('forbidden','audience access denied');};
export const missing=():never=>{throw new ApiError('not_found','audience record not found');};
export function fields(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))return invalid('invalid audience fields');return v as Record<string,unknown>;}
export function ref(v:unknown):string{if(typeof v!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(v))return invalid('invalid audience reference');return v;}
export function revision(v:unknown,zero=false):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<(zero?0:1)||v>=Number.MAX_SAFE_INTEGER)return invalid('invalid audience revision');return v;}
export const FILTERS={stage_is:STAGE_KEYS,source_is:SOURCE_KEYS,trial_attended_not_subscribed:['30','60','90'],paused_since:['30','60','90'],active_subscription:['yes'],formerly_subscribed:['yes']} as const;
export type FilterKey=keyof typeof FILTERS;
export interface Filter{audience_filter_key:FilterKey;audience_filter_value:string}
export function filter(key:unknown,value:unknown):Filter{
 if(typeof key!=='string'||!Object.prototype.hasOwnProperty.call(FILTERS,key)||typeof value!=='string'||!(FILTERS[key as FilterKey] as readonly string[]).includes(value))return invalid('unsupported audience filter');
 return {audience_filter_key:key as FilterKey,audience_filter_value:value};
}
export function evidence(v:unknown):string{if(typeof v!=='string'||!(/^[A-Za-z][A-Za-z0-9_-]{0,127}$/).test(v))return invalid('invalid consent evidence reference');return v;}

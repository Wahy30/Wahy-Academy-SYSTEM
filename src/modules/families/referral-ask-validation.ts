import { ApiError } from '../../contracts/api';
export const invalid=(message:string):never=>{throw new ApiError('validation',message);};
export const conflict=(message:string):never=>{throw new ApiError('conflict',message);};
export const forbidden=():never=>{throw new ApiError('forbidden','referral ask access denied');};
export const missing=():never=>{throw new ApiError('not_found','referral ask not found');};
export function fields(v:unknown,allowed:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!allowed.includes(k)))return invalid('invalid referral fields');return v as Record<string,unknown>;}
export function id(v:unknown):string{if(typeof v!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(v))return invalid('invalid reference');return v;}
export function revision(v:unknown,allowZero=false):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<(allowZero?0:1)||v>=Number.MAX_SAFE_INTEGER)return invalid('invalid expected_revision');return v;}
export const STATES=['unknown','granted','declined','withdrawn'] as const;
export const METHODS=['whatsapp','call','form'] as const;
export const OUTCOMES=['referred','declined'] as const;
export type ConsentState=(typeof STATES)[number];
export type ConsentMethod=(typeof METHODS)[number];
export type Outcome='pending'|(typeof OUTCOMES)[number];
export type Trigger='good_progress'|'surah_completed'|'manual';
export function choice<T extends string>(v:unknown,values:readonly T[]):T{if(!values.includes(v as T))return invalid('invalid referral choice');return v as T;}

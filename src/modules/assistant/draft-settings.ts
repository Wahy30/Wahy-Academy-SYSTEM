import { ApiError } from '../../contracts/api';
import type { Role } from '../../contracts/types';
import { LANGUAGES,type Language } from './draft-engine';
// Agreed by engineer and ChatGPT, unconfirmed by owner. Core alone writes settings.
export const DRAFT_SETTINGS={limit:'assistant.daily_draft_limit',retention:'assistant.draft_retention_days',reviewers:'assistant.draft_review_roles',languages:'assistant.draft_languages'} as const;
export const DAILY_DEFAULT=50,DAILY_MAX=200,RETENTION_DEFAULT=90,RETENTION_MAX=365,REVISION_MAX=200;
export const REVIEW_ROLES=['owner','admin'] as const;
export type DraftRaw={raw_limit:string|null;raw_retention:string|null;raw_reviewers:string|null;raw_languages:string|null};
const invalid=():never=>{throw new ApiError('conflict','assistant configuration unavailable');};
function json(raw:string|null,fallback:unknown):unknown{if(raw===null)return fallback;try{return JSON.parse(raw);}catch{return invalid();}}
function integer(v:unknown,max:number):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>max)return invalid();return v;}
function subset<T extends string>(v:unknown,allowed:readonly T[]):readonly T[]{
 if(!Array.isArray(v)||v.length<1||v.length>allowed.length||v.some(x=>!allowed.includes(x as T))||new Set(v).size!==v.length)return invalid();
 return v as T[];
}
export function draftConfig(raw:DraftRaw){
 return {limit:integer(json(raw.raw_limit,DAILY_DEFAULT),DAILY_MAX),retention:integer(json(raw.raw_retention,RETENTION_DEFAULT),RETENTION_MAX),reviewers:subset<Role>(json(raw.raw_reviewers,REVIEW_ROLES),REVIEW_ROLES),languages:subset<Language>(json(raw.raw_languages,LANGUAGES),LANGUAGES)};
}

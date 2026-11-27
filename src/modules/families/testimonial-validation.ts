import { ApiError } from '../../contracts/api';
import type { TestimonialSettings } from './testimonial-settings';
export const SCOPES=['ads','website','social'] as const;
export type TestimonialScope=(typeof SCOPES)[number];
export const invalid=(s:string):never=>{throw new ApiError('validation',s);};
export const conflict=(s:string):never=>{throw new ApiError('conflict',s);};
export const forbidden=():never=>{throw new ApiError('forbidden','testimonial access denied');};
export const missing=():never=>{throw new ApiError('not_found','testimonial not found');};
export function fields(v:unknown,keys:readonly string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))return invalid('invalid testimonial fields');return v as Record<string,unknown>;}
export function id(v:unknown):string{if(typeof v!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(v))return invalid('invalid reference');return v;}
export function scope(v:unknown):TestimonialScope{if(!SCOPES.includes(v as TestimonialScope))return invalid('invalid testimonial scope');return v as TestimonialScope;}
export function revision(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||v>=Number.MAX_SAFE_INTEGER)return invalid('invalid revision');return v;}
export function givenAt(v:unknown,now:Date):string{if(typeof v!=='string'||!(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/).test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v||Date.parse(v)>now.getTime())return invalid('invalid consent date');return v;}
export function quote(v:unknown,settings:TestimonialSettings):string{if(typeof v!=='string'||!v.trim()||v!==v.trim()||[...v].length>settings.maxLength||/[\p{Cc}\p{Cf}]/u.test(v.replace(/\n/g,'')))return invalid('invalid testimonial text');return v;}
export function evidence(v:unknown):string{if(typeof v!=='string'||!(/^[A-Za-z][A-Za-z0-9_-]{0,127}$/).test(v))return invalid('invalid evidence reference');return v;}
const digits=(s:string)=>s.normalize('NFKC').replace(/[\u0660-\u0669\u06f0-\u06f9]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)>=0x06f0?0x06f0:0x0660)));
const words=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\p{M}\p{Cf}\u0640]/gu,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function assertSafeQuote(text:string,childNames:readonly string[]):void{
  const normalized=digits(text);
  // Conservative: reject @ (including fullwidth) and sequences of >=7 digits with phone separators; no value in error.
  if(normalized.includes('@')||/(?:\p{Nd}[\s\p{P}\p{S}]*){7}/u.test(normalized))return invalid('testimonial contains contact identifiers');
  const body=' '+words(text)+' ',compact=words(text).replace(/ /g,'');
  for(const name of childNames){const n=words(name);if(n&&(body.includes(' '+n+' ')||(n.includes(' ')&&compact.includes(n.replace(/ /g,'')))))return invalid('testimonial contains a child identifier');}
}

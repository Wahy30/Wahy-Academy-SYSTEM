import { ApiError } from '../contracts/api';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Extracted from phone.ts: direction formatting is never persisted in these fields.
export const stripBidi=(value:string)=>value.replace(/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g,'');
// Expense textField's original C0/DEL predicate; strict free text additionally rejects C1.
export const hasControl=(value:string,includeC1=false)=>/[\x00-\x1f\x7f]/.test(value)||(includeC1&&/[\x80-\x9f]/.test(value));
// Strip soft hyphen, Mongolian vowel separator, ZWSP, word joiner, BOM and deprecated bidi formatting.
// Preserve ZWNJ/ZWJ (U+200C/D), combining marks and variation selectors for real words.
export function normalizeTextValue(value:string):string{
  return stripBidi(value).replace(/[\u00ad\u180e\u200b\u2060\u206a-\u206f\ufeff]/g,'').normalize('NFC').replace(/\s+/gu,' ').trim();
}
export function normalizedText(v:unknown,field:string,max:number,required:true,singleLine?:boolean):string;
export function normalizedText(v:unknown,field:string,max:number,required?:false,singleLine?:boolean):string|null;
export function normalizedText(v:unknown,field:string,max:number,required:boolean,singleLine?:boolean):string|null;
export function normalizedText(v:unknown,field:string,max:number,required=false,singleLine=true):string|null{
  const fail=(message:string):never=>{throw new ApiError('validation',message);};
  if(v===null||v===undefined)return required?fail(field+' required'):null;
  if(typeof v!=='string')return fail(field+' must be text');
  if(hasControl(v,true)||(singleLine&&/[\u2028\u2029]/.test(v)))return fail(field+' contains invalid control characters');
  const value=normalizeTextValue(v);
  if(!value.replace(/[\u200c\u200d\s]/gu,''))return required?fail(field+' required'):null;
  if(value.length>max)return fail(field+' too long (max '+max+')');
  return value;
}
// SQLite NOCASE folds ASCII only: preserve that earlier ambiguity rule after NFC.
export const nameComparisonKey=(value:string)=>normalizeTextValue(value).replace(/[A-Z]/g,c=>c.toLowerCase());

import { ApiError } from '../contracts/api';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Extracted from phone.ts: direction formatting is never persisted in these fields.
export const stripBidi=(value:string)=>value.replace(/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g,'');
// Expense textField's original C0/DEL predicate; strict free text additionally rejects C1.
export const hasControl=(value:string,includeC1=false)=>/[\x00-\x1f\x7f]/.test(value)||(includeC1&&/[\x80-\x9f]/.test(value));
// Strip soft hyphen, Mongolian vowel separator, ZWSP, word joiner, BOM and deprecated bidi formatting.
// Preserve ZWNJ/ZWJ (U+200C/D), combining marks and variation selectors for real words.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// All normalized text limits are UTF-16 code units, not characters; measured after cleanup.
export const MAX_NAME_UNITS=120;
type TextMode=boolean|'multiline';
export function normalizeTextValue(value:string,multiline=false):string{
  const clean=stripBidi(value).replace(/[\u00ad\u180e\u200b\u2060\u206a-\u206f\ufeff]/g,'').normalize('NFC');
  return multiline?clean.replace(/\r\n|[\u2028\u2029]/g,'\n').split('\n').map(line=>line.replace(/\s+/gu,' ').trim()).join('\n').trim():clean.replace(/\s+/gu,' ').trim();
}
export function normalizedText(v:unknown,field:string,max:number,required:true,singleLine?:TextMode):string;
export function normalizedText(v:unknown,field:string,max:number,required?:false,singleLine?:TextMode):string|null;
export function normalizedText(v:unknown,field:string,max:number,required:boolean,singleLine?:TextMode):string|null;
export function normalizedText(v:unknown,field:string,max:number,required=false,singleLine:TextMode=true):string|null{
  // سبب منظم + اسم الحقل: الواجهة بتحوّلهم لنص عربي فيه السبب وخطوة الإصلاح.
  const fail=(reason:'field_required'|'field_too_long'|'field_invalid_format'):never=>{throw new ApiError('validation',field+' '+reason,reason,field);};
  if(v===null||v===undefined)return required?fail('field_required'):null;
  if(typeof v!=='string')return fail('field_invalid_format');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if(/[\uD800-\uDFFF]/u.test(v))return fail('field_invalid_format');
  const multiline=singleLine==='multiline',controls=multiline?v.replace(/\r\n|\n/g,''):v;
  if(hasControl(controls,true)||(singleLine===true&&/[\u2028\u2029]/.test(v)))return fail('field_invalid_format');
  const value=normalizeTextValue(v,multiline);
  if(!value.replace(/[\u200c\u200d\s]/gu,''))return required?fail('field_required'):null;
  if(value.length>max)return fail('field_too_long');
  return value;
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// New explicit multiline mode preserves line breaks; legacy false mode retains collapsed whitespace and control rejection.
export const normalizedMultilineText=(v:unknown,field:string,max:number):string=>normalizedText(v,field,max,true,'multiline');
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Comparison only: supersedes the ASCII-only key; retain existing cleanup, use locale-independent Unicode lowercase, remove U+0307 and restore NFC. Never persist this key as display text.
export const nameComparisonKey=(value:string)=>normalizeTextValue(value).toLowerCase().replace(/\u0307/g,'').normalize('NFC');

// بحث الاسم: مفتاح مقارنة فقط (مش بيتخزن ولا بيتعرض) — شيل التشكيل والتطويل، ووحّد الهمزات (أ إ آ ٱ ← ا)،
// والتاء المربوطة (ة ← ه)، والألف المقصورة والياء المهموزة (ى ئ ← ي)، والواو المهموزة (ؤ ← و)، وصغّر المسافات.
export function searchNameKey(value:string):string{
  return normalizeTextValue(value)
    .replace(/[\u0640\u064b-\u0652\u0670\u06d6-\u06ed]/g,'')
    .replace(/[\u0622\u0623\u0625\u0671]/g,'\u0627')
    .replace(/\u0629/g,'\u0647')
    .replace(/[\u0649\u0626]/g,'\u064a')
    .replace(/\u0624/g,'\u0648')
    .replace(/\s+/g,' ')
    .trim()
    .toLowerCase();
}
/** نفس تطبيع searchNameKey في SQL — يتطبق على العمود عشان المطابقة تبقى جزئية في أي موضع من الاسم. */
export function searchNameSql(expr:string):string{
  const reps:[string,string][]=[['\u0640',''],['\u064b',''],['\u064c',''],['\u064d',''],['\u064e',''],['\u064f',''],['\u0650',''],['\u0651',''],['\u0652',''],['\u0670',''],['\u0622','\u0627'],['\u0623','\u0627'],['\u0625','\u0627'],['\u0671','\u0627'],['\u0629','\u0647'],['\u0649','\u064a'],['\u0626','\u064a'],['\u0624','\u0648']];
  let sql=`LOWER(COALESCE(${expr},''))`;
  for(const [from,to] of reps)sql=`REPLACE(${sql},'${from}','${to}')`;
  for(let i=0;i<3;i++)sql=`REPLACE(${sql},'  ',' ')`;
  return `TRIM(${sql})`;
}
/** نمط LIKE «يحتوي» مع تهريب % و _ و \ — يستخدم مع ESCAPE '\\'. */
export const likeContains=(key:string):string=>'%'+key.replace(/[%_\\]/g,m=>'\\'+m)+'%';

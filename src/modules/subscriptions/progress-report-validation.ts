import { ApiError } from '../../contracts/api';
import { CHILD_LEVEL_KEYS } from '../families/keys';
import { isIsoDate } from '../../shared/time';

export const invalid=(message:string):never=>{throw new ApiError('validation',message);};
export const conflict=(message:string):never=>{throw new ApiError('conflict',message);};
export const CORRECTION_REASONS=['accuracy','missing_information','other'] as const;
export type CorrectionReason=(typeof CORRECTION_REASONS)[number];
export type Level=(typeof CHILD_LEVEL_KEYS)[number];
export interface ProgressContent {memorized_from:string|null;memorized_to:string|null;report_level_key:Level|null;rating:number|null;surah_completed:boolean|null;teacher_notes:string|null}
export function fields(value:unknown,allowed:readonly string[]):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))return invalid('invalid report fields');
  return value as Record<string,unknown>;
}
export function reportId(value:unknown):string{if(typeof value!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(value))return invalid('invalid report reference');return value;}
export function monthKey(value:unknown):string{if(typeof value!=='string'||!(/^\d{4}-(0[1-9]|1[0-2])$/).test(value)||!isIsoDate(value+'-01')||value>='9999-12')return invalid('invalid report month');return value;}
export function nextMonth(month:string):string{const year=Number(month.slice(0,4)),m=Number(month.slice(5));return String(m===12?year+1:year).padStart(4,'0')+'-'+String(m===12?1:m+1).padStart(2,'0');}
export function revision(value:unknown):number{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<1)return invalid('expected_revision required');return value;}
export function correctionReason(value:unknown):CorrectionReason{if(!CORRECTION_REASONS.includes(value as CorrectionReason))return invalid('correction reason required');return value as CorrectionReason;}
const optional=(v:unknown)=>v===undefined||v===null;
function reference(v:unknown):{text:string;kind:'surah'|'juz';order:number}|null{
  if(optional(v))return null;
  if(typeof v!=='string')return invalid('invalid memorization reference');
  const s=/^surah:([1-9]\d{0,2}):([1-9]\d{0,2})$/.exec(v),j=/^juz:([1-9]\d?)$/.exec(v);
  // Provisional structural references, not a Quran edition/ayah-count validator. No free text in parent projection.
  if(s&&Number(s[1])<=114&&Number(s[2])<=286)return {text:v,kind:'surah',order:Number(s[1])*1000+Number(s[2])};
  if(j&&Number(j[1])<=30)return {text:v,kind:'juz',order:Number(j[1])};
  return invalid('memorization must use a surah:verse or juz reference');
}
export function parseContent(value:unknown):ProgressContent{
  const v=fields(value,['memorized_from','memorized_to','report_level_key','rating','surah_completed','teacher_notes']),from=reference(v.memorized_from),to=reference(v.memorized_to);
  if((from===null)!==(to===null)||(from&&to&&(from.kind!==to.kind||from.order>to.order)))return invalid('invalid memorization range');
  if(!optional(v.report_level_key)&&!CHILD_LEVEL_KEYS.includes(v.report_level_key as Level))return invalid('invalid report_level_key');
  if(!optional(v.rating)&&(typeof v.rating!=='number'||!Number.isInteger(v.rating)||v.rating<1||v.rating>5))return invalid('rating must be an integer 1–5');
  if(!optional(v.surah_completed)&&typeof v.surah_completed!=='boolean')return invalid('surah_completed must be boolean');
  if(!optional(v.teacher_notes)&&(typeof v.teacher_notes!=='string'||v.teacher_notes.length>500||v.teacher_notes.trim()==='[REDACTED]'))return invalid('invalid teacher_notes');
  return {memorized_from:from?.text??null,memorized_to:to?.text??null,report_level_key:optional(v.report_level_key)?null:v.report_level_key as Level,rating:optional(v.rating)?null:v.rating as number,surah_completed:optional(v.surah_completed)?null:v.surah_completed as boolean,teacher_notes:typeof v.teacher_notes==='string'?v.teacher_notes.trim()||null:null};
}
export function requireComplete(content:ProgressContent):void{if(content.report_level_key===null||content.rating===null||content.surah_completed===null)invalid('level, rating and surah_completed are required on submission');}

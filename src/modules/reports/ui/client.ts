import { STAGE_KEYS, type StageKey } from '../../../contracts/types';
import { isIsoDate } from '../../../shared/time';
import { permissionScope } from '../../../web/access';
import { api, HttpError, type Me } from '../../../web/api';
export const canReadReports=(me:Me)=>permissionScope(me,'reports.read')==='all';
export type Sample={count:number;small_sample:boolean};
export type Measure=number|null;
export type Funnel={from:string;to:string;entered:Record<StageKey,Measure>;converted:Measure;stageSamples:Record<StageKey,Sample|null>;convertedSample:Sample|null};
export const HOUR_KEYS=['opening_hours','closing_hours','added_hours','new_hours','upgrade_hours','stopped_hours','lost_hours','reduction_hours','erased_hours','reserved_hours','taught_hours','hours_churn_percent','students_active_start','students_stopped','student_churn_percent'] as const;
export type HourKey=typeof HOUR_KEYS[number];
export type Hours={month:string;metrics:Record<HourKey,Measure>;samples:{opening:Sample|null;stopped:Sample|null;hoursChurn:Sample|null;studentChurn:Sample|null};volumeSamples:Record<string,Sample|null>};
export type Reason={key:string;count:Measure;hours:Measure;previousCount:Measure;previousHours:Measure;countDelta:Measure;hoursDelta:Measure;smallSample:boolean|null;previousSmallSample:boolean|null};
export type StopReasons={month:string;previousMonth:string;currentSample:Sample|null;previousSample:Sample|null;reasons:Reason[]};
export type ReportGaps={cohortConversion:null;firstPayment:null;conversionRate:null;subscriptionChanges:null;billableHours:null;teacherCapacity:null;dataCompleteness:null;weeklyReport:null;ownerReport:null};
// No hypothetical requests, no financial totals or client-side reconstruction.
export const reportGaps:ReportGaps={cohortConversion:null,firstPayment:null,conversionRate:null,subscriptionChanges:null,billableHours:null,teacherCapacity:null,dataCompleteness:null,weeklyReport:null,ownerReport:null};
export const validRange=(from:string,to:string)=>isIsoDate(from)&&isIsoDate(to)&&Date.parse(to)>Date.parse(from)&&Date.parse(to)-Date.parse(from)<=31*86400000;
export const validMonth=(month:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(month)&&month>='1001-01'&&month<='9998-12';
export function previousMonth(month:string){const [y,m]=month.split('-').map(Number);return m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0');}
const object=(value:unknown):Record<string,unknown>|null=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
const value=(v:unknown,signed=false,integer=false):Measure=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=Number.MAX_SAFE_INTEGER&&(signed||v>=0)&&(!integer||Number.isSafeInteger(v))?(v===0?0:v):null;
const flag=(v:unknown):boolean|null=>typeof v==='boolean'?v:null;
const sample=(v:unknown):Sample|null=>{const r=object(v),n=value(r?.count,false,true),small=flag(r?.small_sample);return n!==null&&small!==null&&small===(n<20)?{count:n,small_sample:small}:null;};
const malformed=()=>new HttpError(500,'internal');
function envelope(v:unknown){const r=object(v);if(!r||r.source!=='system'||r.timezone!=='Africa/Cairo')throw malformed();return r;}
async function read(me:Me,path:string,query:Record<string,string>,signal:AbortSignal){if(!canReadReports(me))throw new HttpError(403,'forbidden');return envelope(await api<unknown>('GET',path+'?'+new URLSearchParams(query),undefined,signal));}
export async function loadFunnel(me:Me,from:string,to:string,signal:AbortSignal):Promise<Funnel>{
  if(!canReadReports(me))throw new HttpError(403,'forbidden');if(!validRange(from,to))throw new HttpError(400,'validation');
  const r=await read(me,'/reports/funnel',{from,to},signal);
  if(r.from!==from||r.to!==to||r.basis!=='event_date'||r.to_exclusive!==true||!object(r.entered))throw malformed();
  const entered=object(r.entered)!,samples=object(r.samples),stageSamples=object(samples?.entered);
  const stages=Object.fromEntries(STAGE_KEYS.map(k=>[k,sample(stageSamples?.[k])])) as Funnel['stageSamples'];
  // Sparse entered map: the server explicitly emits a zero sample for a stage with no transitions.
  // Without that explicit zero, absent/invalid values stay null. Never default a missing response field to zero.
  const counts=Object.fromEntries(STAGE_KEYS.map(k=>[k,Object.hasOwn(entered,k)?value(entered[k],false,true):stages[k]?.count===0?0:null])) as Funnel['entered'];
  return {from,to,entered:counts,converted:value(r.converted,false,true),stageSamples:stages,convertedSample:sample(samples?.converted)};
}
export async function loadHours(me:Me,month:string,signal:AbortSignal):Promise<Hours>{
  if(!canReadReports(me))throw new HttpError(403,'forbidden');if(!validMonth(month))throw new HttpError(400,'validation');
  const r=await read(me,'/reports/hours',{month},signal);if(r.month!==month)throw malformed();
  const s=object(r.samples),metrics=Object.fromEntries(HOUR_KEYS.map(k=>[k,value(r[k],false,k==='students_active_start'||k==='students_stopped')])) as Hours['metrics'];
  return {month,metrics,samples:{opening:sample(s?.opening_students),stopped:sample(s?.stopped_students),hoursChurn:sample(s?.hours_churn),studentChurn:sample(s?.student_churn)},volumeSamples:Object.fromEntries(HOUR_KEYS.filter(k=>k.endsWith('_hours')).map(k=>[k,sample(s?.[k])]))};
}
export async function loadStopReasons(me:Me,month:string,signal:AbortSignal):Promise<StopReasons>{
  if(!canReadReports(me))throw new HttpError(403,'forbidden');if(!validMonth(month))throw new HttpError(400,'validation');
  const r=await read(me,'/reports/stop-reasons',{month},signal);if(r.month!==month||r.previous_month!==previousMonth(month)||!Array.isArray(r.reasons))throw malformed();
  const seen=new Set<string>(),reasons=r.reasons.map((entry:unknown):Reason=>{const a=object(entry),k=a?.stop_reason_key;if(!a||typeof k!=='string'||!/^[a-z][a-z0-9_]{0,79}$/.test(k)||seen.has(k))throw malformed();seen.add(k);
    return {key:k,count:value(a.count,false,true),hours:value(a.hours),previousCount:value(a.previous_count,false,true),previousHours:value(a.previous_hours),countDelta:value(a.count_delta,true,true),hoursDelta:value(a.hours_delta,true),smallSample:flag(a.small_sample),previousSmallSample:flag(a.previous_small_sample)};});
  const s=object(r.samples);return {month,previousMonth:previousMonth(month),currentSample:sample(s?.current),previousSample:sample(s?.previous),reasons};
}

import { ApiError } from '../../contracts/api';
export const DAY_MS=86400000;
export const WARNING_SETTINGS={enabled:'assistant.reschedule_warning_enabled',threshold:'assistant.reschedule_warning_threshold',windowDays:'assistant.reschedule_warning_window_days'} as const;
export type WarningRaw=Record<keyof typeof WARNING_SETTINGS,string|null>;
export const invalid=():never=>{throw new ApiError('validation','invalid reschedule warning input');};
export const conflict=():never=>{throw new ApiError('conflict','reschedule warning changed or unavailable');};
export const forbidden=():never=>{throw new ApiError('forbidden','reschedule warning access denied');};
export function exact(input:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!input||typeof input!=='object'||Array.isArray(input)||(Object.getPrototypeOf(input)!==Object.prototype&&Object.getPrototypeOf(input)!==null))return invalid();
 const actual=Reflect.ownKeys(input);if(actual.length!==keys.length||actual.some(k=>typeof k!=='string'||!keys.includes(k)||!('value' in Object.getOwnPropertyDescriptor(input,k)!)))return invalid();
 return input as Record<string,unknown>;
}
function int(v:unknown,min:number,max:number){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)return invalid();return v;}
export function warningConfig(raw:WarningRaw){
 function parse(v:string|null,d:unknown):unknown{if(v===null)return d;try{return JSON.parse(v);}catch{return conflict();}}
 try{const enabled=parse(raw.enabled,false);if(typeof enabled!=='boolean')return conflict();return {enabled,threshold:int(parse(raw.threshold,3),1,20),windowDays:int(parse(raw.windowDays,30),1,90)};}catch{return conflict();}
}
export function instant(v:unknown):number{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return invalid();const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v)return invalid();return n;}
export type ChangeFact={lessonKey:string;kind:'cancelled'|'rescheduled'|'scheduled'|'held'|'student_absent'|'teacher_absent';party:'family'|'teacher'|'academy'|null;at:string};
const kinds=['cancelled','rescheduled','scheduled','held','student_absent','teacher_absent'],parties=['family','teacher','academy'];
// Pure evaluator: a trusted complete projection as of one time, not an event ingest endpoint.
export function evaluateWarning(facts:readonly ChangeFact[],asOf:string,threshold:number,windowDays:number,reviewedAt:string|null){
 const now=instant(asOf),floor=now-int(windowDays,1,90)*DAY_MS,reviewed=reviewedAt===null?null:instant(reviewedAt);
 int(threshold,1,20);if(reviewed!==null&&reviewed>now)return invalid();
 const unique=new Map<string,{signature:string;qualifies:boolean}>();
 for(const raw of facts){
  const f=exact(raw,['lessonKey','kind','party','at']),at=instant(f.at);
  if(typeof f.lessonKey!=='string'||!/^demo_[a-z0-9_]{1,60}$/.test(f.lessonKey)||typeof f.kind!=='string'||!kinds.includes(f.kind)||!(f.party===null||typeof f.party==='string'&&parties.includes(f.party))||at>now)return invalid();
  const change=f.kind==='cancelled'||f.kind==='rescheduled';if(change&&f.party===null||!change&&f.party!==null)return invalid();
  const signature=JSON.stringify([f.kind,f.party,f.at]),prior=unique.get(f.lessonKey);
  if(prior&&prior.signature!==signature)return invalid();
  unique.set(f.lessonKey,{signature,qualifies:change&&f.party==='family'&&at>=floor&&(reviewed===null||at>reviewed)});
 }
 if(reviewed!==null&&now-reviewed<windowDays*DAY_MS)return false;
 return [...unique.values()].filter(f=>f.qualifies).length>=threshold;
}

// Partial Task 9 — Billing Slice 1 (A), UNREVIEWED.
import { ApiError } from '../../contracts/api';
import { CURRENCIES, type Currency } from '../../contracts/types';
import { isIsoDate } from '../../shared/time';
import { readConfig } from '../../config/read';
import { configDefinition } from '../../config/registry';
// Keep the legacy export as the registry default; new operations read the live value.
export const MAX_ALLOCATIONS:number=configDefinition('finance.max_allocations').default;
export const HARD_MAX_ALLOCATIONS=50, MAX_BODY_BYTES=16*1024, MAX_PAGE_SIZE=100;
export async function allocationLimit(db:D1Database){return Math.min(HARD_MAX_ALLOCATIONS,await readConfig(db,'finance.max_allocations'));}
export function checkAllocationLimit(count:number,limit:number){if(count<1||count>Math.min(limit,HARD_MAX_ALLOCATIONS))return invalid('expected 1–'+Math.min(limit,HARD_MAX_ALLOCATIONS)+' allocations');}
export const invalid=(message:string):never=>{throw new ApiError('validation',message);};
export const conflict=(message='payment conflicts with existing records'):never=>{throw new ApiError('conflict',message);};
const ULID=/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isId=(v:unknown):v is string=>typeof v==='string'&&ULID.test(v);
function object(v:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))return invalid('invalid payment fields');
  return v as Record<string,unknown>;
}
function id(v:unknown,field:string):string{if(!isId(v))return invalid(field+' must be a ULID');return v;}
function amount(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<=0)return invalid('amount must be a positive integer in minor units');return v;}
function opaque(v:unknown,field:string):string{if(typeof v!=='string'||!UUID.test(v))return invalid(field+' must be a random UUID v4');return v.toLowerCase();}
export interface AllocationInput{invoice_id:string;amount:number}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export function duplicateAck(value:unknown):boolean{if(value!==undefined&&typeof value!=='boolean')return invalid('duplicate_ack must be boolean');return value===true;}
export interface PaymentInput{family_id:string;amount:number;currency:Currency;paid_at:string;idempotency_key:string;txn_ref:string|null;allocations:AllocationInput[];duplicate_ack?:boolean}
export function normalize(input:unknown,limit=MAX_ALLOCATIONS,replayCandidate=false,allowAck=false):PaymentInput{
  const v=object(input,['family_id','amount','currency','paid_at','idempotency_key','txn_ref','allocations',...(allowAck?['duplicate_ack']:[])]),ack=duplicateAck(v.duplicate_ack);
  const family_id=id(v.family_id,'family_id'),total=amount(v.amount);
  if(!CURRENCIES.includes(v.currency as Currency))return invalid('explicit supported currency required');
  const paid_at=v.paid_at;
  if(typeof paid_at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(paid_at)||!isIsoDate(paid_at.slice(0,10))||!Number.isFinite(Date.parse(paid_at))||new Date(paid_at).toISOString()!==paid_at)return invalid('paid_at must be a valid UTC ISO instant');
  // Conservative UUID-only references and allocation limit unconfirmed, owner to confirm.
  // No method_key policy, card data, notes or arbitrary transaction text in this slice.
  const idempotency_key=opaque(v.idempotency_key,'idempotency_key'),txn_ref=v.txn_ref===undefined||v.txn_ref===null?null:opaque(v.txn_ref,'txn_ref');
  // Parse a possible historical replay up to the invariant cap; check the current policy before any new write.
  if(!Array.isArray(v.allocations)||v.allocations.length<1||v.allocations.length>(replayCandidate?HARD_MAX_ALLOCATIONS:Math.min(limit,HARD_MAX_ALLOCATIONS)))return invalid('expected 1–'+Math.min(limit,HARD_MAX_ALLOCATIONS)+' allocations');
  const seen=new Set<string>();let remaining=total;
  const allocations=v.allocations.map((item:unknown)=>{
    const a=object(item,['invoice_id','amount']),invoice_id=id(a.invoice_id,'invoice_id'),n=amount(a.amount);
    if(seen.has(invoice_id))return invalid('duplicate invoice allocation');
    if(n>remaining)return invalid('allocations must equal payment amount');
    seen.add(invoice_id);remaining-=n;return {invoice_id,amount:n};
  }).sort((a,b)=>a.invoice_id.localeCompare(b.invoice_id));
  if(remaining!==0)return invalid('allocations must equal payment amount');
  return {family_id,amount:total,currency:v.currency as Currency,paid_at,idempotency_key,txn_ref,allocations,...(ack?{duplicate_ack:true}:{})};
}
export async function sha256(v:string):Promise<string>{
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
// JSON.parse checks grammar; inspect the original lexemes before returning any parsed value.
// Iterative stack: bounded by the already enforced byte limit, not the JS call stack.
function strictPaymentJson(text:string):unknown{
  const parsed:unknown=JSON.parse(text),stack:(Set<string>|null)[]=[];
  for(let i=0;i<text.length;){
    const ch=text[i]!;
    if(ch==='"'){
      const start=i++;
      while(text[i]!=='"'){if(text[i]==='\\')i++;i++;}
      i++;
      let next=i;while(next<text.length&&/[ \t\r\n]/.test(text[next]!))next++;
      if(text[next]===':'){
        const keys=stack[stack.length-1]!,key=JSON.parse(text.slice(start,i)) as string;
        if(keys.has(key))return invalid('invalid JSON or UTF-8');
        keys.add(key);
      }
      continue;
    }
    if(ch==='{'||ch==='['){stack.push(ch==='{'?new Set<string>():null);i++;continue;}
    if(ch==='}'||ch===']'){stack.pop();i++;continue;}
    if(ch==='-'||/[0-9]/.test(ch)){
      const start=i++;
      while(i<text.length&&/[0-9.eE+-]/.test(text[i]!))i++;
      const token=text.slice(start,i);
      if(token==='-0'||!(/^-?(0|[1-9][0-9]*)$/).test(token))return invalid('amount must be a positive integer in minor units');
      continue;
    }
    i++;
  }
  return parsed;
}
export async function readJson(req:Request):Promise<unknown>{
  if(req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!=='application/json')return invalid('expected application/json');
  const length=req.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BODY_BYTES))return invalid('body too large or invalid Content-Length');
  if(!req.body)return invalid('empty body');
  const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false});let size=0,text='';
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
      if(size>MAX_BODY_BYTES){await reader.cancel().catch(()=>{});return invalid('body too large');}
      text+=decoder.decode(value,{stream:true});}
    return strictPaymentJson(text+decoder.decode());
  }catch(e){if(e instanceof ApiError)throw e;return invalid('invalid JSON or UTF-8');}finally{reader.releaseLock();}
}

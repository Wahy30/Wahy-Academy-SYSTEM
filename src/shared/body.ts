import { ApiError } from '../contracts/api';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Global ceiling, retaining the existing narrower import (8 KiB), billing (16 KiB) and meta (32 KiB) budgets.
export const MAX_REQUEST_BODY_BYTES=64*1024;
export const PAYMENT_BODY_BYTES=16*1024, META_BODY_BYTES=32*1024, IMPORT_BODY_BYTES=8192, IMAGE_BODY_BYTES=768*1024;
const invalid=(message:string):never=>{throw new ApiError('validation',message);};
export class BodyTooLarge extends ApiError { constructor(){super('validation','body too large');} }
type BodyPolicy={max:number;lengthError:string;sizeError:string;textError:string;jsonError:string;emptyError:string;integerLexemes:boolean};
const GENERAL:BodyPolicy={max:MAX_REQUEST_BODY_BYTES,lengthError:'body too large or invalid Content-Length',sizeError:'body too large',textError:'invalid JSON or UTF-8',jsonError:'invalid JSON or UTF-8',emptyError:'empty body',integerLexemes:false};
const PAYMENT:BodyPolicy={...GENERAL,max:PAYMENT_BODY_BYTES,integerLexemes:true};
const META:BodyPolicy={...GENERAL,max:META_BODY_BYTES,lengthError:'body exceeds 32 KiB or invalid Content-Length',sizeError:'body exceeds 32 KiB',textError:'invalid UTF-8 or unreadable body',jsonError:'invalid JSON'};
const IMPORT:BodyPolicy={...GENERAL,max:IMPORT_BODY_BYTES,lengthError:'invalid import row',sizeError:'invalid import row',textError:'invalid import row',jsonError:'invalid import row',emptyError:'invalid import row'};
const IMAGE:BodyPolicy={...GENERAL,max:IMAGE_BODY_BYTES,lengthError:'image too large or invalid Content-Length',sizeError:'image too large',textError:'invalid JSON or UTF-8',jsonError:'invalid JSON or UTF-8'};
export type BodyKind='general'|'payment'|'meta'|'import'|'image';
const policies={general:GENERAL,payment:PAYMENT,meta:META,import:IMPORT,image:IMAGE};
export const bodyKindMax=(kind:BodyKind):number=>policies[kind].max;
export function requireMedia(req:Request,media='application/json'){
  if(req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!==media)return invalid('expected '+media);
}
// Keep the original stream available to handlers that do not use the JSON parser; cache only per Request.
const buffered=new WeakMap<Request,Promise<Uint8Array|null>>();
async function collect(req:Request,max=MAX_REQUEST_BODY_BYTES):Promise<Uint8Array|null>{
  const length=req.headers.get('content-length');
  if(length!==null&&/^\d+$/.test(length)&&Number(length)>max)throw new BodyTooLarge();
  if(!req.body)return null;
  const reader=req.clone().body!.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
      if(size>max){void reader.cancel().catch(()=>{});void req.body.cancel().catch(()=>{});throw new BodyTooLarge();}
      chunks.push(value);}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return bytes;
  }finally{reader.releaseLock();}
}
export function capBody(req:Request,max=MAX_REQUEST_BODY_BYTES):Promise<Uint8Array|null>{
  let pending=buffered.get(req);if(!pending){pending=collect(req,max);buffered.set(req,pending);}return pending;
}
export async function readText(req:Request,kind:BodyKind='general',media='application/json'):Promise<string>{
  requireMedia(req,media);const p=policies[kind],length=req.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>p.max)){
    if(/^\d+$/.test(length)&&Number(length)>Math.max(MAX_REQUEST_BODY_BYTES,p.max))throw new BodyTooLarge();
    return invalid(p.lengthError);
  }
  try{const bytes=await capBody(req,p.max);if(bytes===null)return invalid(p.emptyError);if(bytes.byteLength>p.max)return invalid(p.sizeError);
    return new TextDecoder('utf-8',{fatal:true,ignoreBOM:false}).decode(bytes);
  }catch(e){if(e instanceof ApiError)throw e;return invalid(p.textError);}
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// JSON.parse checks grammar; inspect the original lexemes before returning any parsed value.
// Iterative stack: bounded by the already enforced byte limit, not the JS call stack.
function strictJson(text:string,policy:BodyPolicy):unknown{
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
        if(keys.has(key))return invalid(policy.jsonError);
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
      // الرسالة دي بتغطي أي رقم عشري في أي خانة (اسم الخانة مش معروف هنا)، فبتحمل سبب عام للتحقق
      if(policy.integerLexemes&&(token==='-0'||!(/^-?(0|[1-9][0-9]*)$/).test(token)))throw new ApiError('validation','amount must be a positive integer in minor units','field_invalid_format');
      continue;
    }
    i++;
  }
  return parsed;
}
const parsed=new WeakMap<Request,Map<BodyKind,Promise<unknown>>>();
export function readJson(req:Request,kind:BodyKind='general'):Promise<unknown>{
  let entries=parsed.get(req);if(!entries){entries=new Map();parsed.set(req,entries);}
  let pending=entries.get(kind);if(!pending){pending=(async()=>{const text=await readText(req,kind);try{return strictJson(text,policies[kind]);}catch(e){if(e instanceof ApiError)throw e;return invalid(policies[kind].jsonError);}})();entries.set(kind,pending);}
  return pending;
}
export async function readJsonObject(req:Request,kind:BodyKind='general'):Promise<Record<string,unknown>>{
  const value=await readJson(req,kind);
  if(!value||typeof value!=='object'||Array.isArray(value))return invalid(kind==='import'?'invalid import row':'expected JSON object');
  return value as Record<string,unknown>;
}

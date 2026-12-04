import { KINDS, validRowNumber, type ImportKind } from './mapping-model';
import { assertPayloadBudget, type Payload } from './normalize';
export type Rejection = 'client_invalid'|'server_rejected'|'dependency_failed';
// existing: succeeded by reusing a record already in the system (nothing new created). QA-I16.
export type Counts = {total:number;succeeded:number;existing:number;failed:number;pending:number;duplicates_rejected:number;no_list_price:number};
export type RowStatus = 'pending'|'succeeded'|'failed'|'erased';
export type Detail = {kind:ImportKind;row_number:number;status:RowStatus;reason_key:string|null;origin:'client'|'server'};
export type Cursor = {after_kind:ImportKind;after_row:number};
// declared: rows the workbook had, recorded when the session was created (null for older sessions).
export type Report = Counts & {status:'open'|'sealed'|'completed';declared:Record<ImportKind,number|null>;by_kind:Record<ImportKind,Counts>;rows:Detail[];next:Cursor|null};
export const REASONS = ['client_invalid','server_rejected','dependency_failed','duplicate_or_ambiguous_teacher','duplicate_or_ambiguous_child','duplicate_or_ambiguous_subscription','no_list_price','importer_inactive','teacher_account_inactive','existing_teacher','existing_teacher_differs','invalid_teacher','invalid_family','family_contact_conflict','existing_family_differs','existing_family','family_closed','invalid_child','family_or_child_invalid','invalid_subscription','teacher_at_capacity','teacher_unavailable','schedule_conflict','teacher_not_bookable','job_failed_or_expired','family_erased','contact_removed'] as const;
export const SAFE_ERRORS = ['file_format','file_size','workbook_limit','workbook_empty','cancelled','parse_timeout','parse_failed','layout_changed','unknown_field','ambiguous_mapping','required_mapping','exclusive_reference','conversion_required','required','invalid_value','invalid_enum','invalid_reference','invalid_amount','invalid_date','invalid_list','invalid_schedule','invalid_phone','duplicate_phone','body_limit','not_confirmed','already_running','uncertain_write','seal_mismatch','incomplete','unauthorized','forbidden','not_found','validation','conflict','rate_limited','network','internal','report_invalid','storage_unavailable'] as const;
export function safeError(e:unknown):string {return e instanceof Error && (SAFE_ERRORS as readonly string[]).includes(e.message)?e.message:'internal';}
export function safeReason(v:unknown):string {return typeof v==='string'&&(REASONS as readonly string[]).includes(v)?v:'unknown_reason';}
export class ImportError extends Error {constructor(readonly status:number,code:string){super((SAFE_ERRORS as readonly string[]).includes(code)?code:'internal');}}
export const validImportId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
export type StageAck={id:string;status:'pending'};
export type RowOutcome={row_number:number;status:RowStatus;reason_key:string|null};
export type ImportClient = {create:(declared?:Record<ImportKind,number>)=>Promise<{id:string;status:'open'}>;stage:(id:string,kind:ImportKind,p:Payload)=>Promise<StageAck>;rowStatus:(kind:ImportKind,id:string)=>Promise<RowOutcome>;reject:(id:string,kind:ImportKind,row:number,reason:Rejection)=>Promise<unknown>;report:(id:string,cursor?:Cursor)=>Promise<Report>;seal:(id:string,counts:Record<ImportKind,number>)=>Promise<unknown>;complete:(id:string)=>Promise<unknown>};
export function rejectionBody(kind:ImportKind,row:number,reason:Rejection) {
  if(!KINDS.includes(kind)||!validRowNumber(row)||!['client_invalid','server_rejected','dependency_failed'].includes(reason))throw new Error('validation');
  return {kind,row_number:row,reason_key:reason};
}
export function makeClient(signal:AbortSignal,transport=fetch):ImportClient {
  async function request<T>(method:string,path:string,body?:unknown):Promise<T>{
    if(signal.aborted)throw new Error('cancelled');
    let res:Response;try{res=await transport('/api/imports'+path,{method,credentials:'same-origin',cache:'no-store',signal,headers:body===undefined?undefined:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});}catch{throw new Error(signal.aborted?'cancelled':'network');}
    const data=await res.json().catch(()=>null);
    if(!res.ok)throw new ImportError(res.status,typeof data?.error?.code==='string'?data.error.code:'internal');
    if(!data)throw new Error('report_invalid');return data as T;
  }
  const path=(id:string)=>{if(!validImportId(id))throw new Error('validation');return '/'+encodeURIComponent(id);};
  return {
    create:(declared)=>request('POST','',declared?{declared}:{}),stage:async(id,kind,p)=>{assertPayloadBudget(p);if(!KINDS.includes(kind)||!validRowNumber(p.row_number))throw new Error('validation');const ack=await request<StageAck>('POST',path(id)+'/'+kind,p);if(!validImportId(ack.id)||ack.status!=='pending')throw new Error('uncertain_write');return {id:ack.id,status:ack.status};},
    rowStatus:async(kind,id)=>{if(!KINDS.includes(kind)||!validImportId(id))throw new Error('validation');const v=await request<RowOutcome>('GET','/'+kind+path(id));if(!validRowNumber(v.row_number)||!['pending','succeeded','failed','erased'].includes(v.status))throw new Error('report_invalid');return {row_number:v.row_number,status:v.status,reason_key:v.reason_key===null?null:safeReason(v.reason_key)};},
    reject:(id,kind,row,reason)=>request('POST',path(id)+'/rejections',rejectionBody(kind,row,reason)),
    report:async(id,cursor)=>parseReport(await request('GET',path(id)+'/report'+(cursor?'?after_kind='+cursor.after_kind+'&after_row='+cursor.after_row:''))),
    seal:(id,counts)=>request('POST',path(id)+'/seal',counts),complete:id=>request('POST',path(id)+'/complete',{})
  };
}
export const rowKey=(kind:ImportKind,row:number)=>kind+':'+row;
const ordered=(a:Cursor,b:Cursor)=>a.after_kind<b.after_kind||(a.after_kind===b.after_kind&&a.after_row<b.after_row);
export async function scanReport(client:ImportClient,id:string,signal:AbortSignal):Promise<{report:Report;rows:Map<string,Detail>}> {
  let cursor:Cursor|undefined,first:Report|undefined;const rows=new Map<string,Detail>();
  do{
    if(signal.aborted)throw new Error('cancelled');
    const page=await client.report(id,cursor);first??=page;
    if(!Array.isArray(page.rows)||page.rows.length>100)throw new Error('report_invalid');
    for(const r of page.rows){const key=rowKey(r.kind,r.row_number);if(!KINDS.includes(r.kind)||!validRowNumber(r.row_number)||rows.has(key))throw new Error('report_invalid');rows.set(key,r);}
    const next=page.next,last=page.rows.at(-1);
    if(next&&(!last||next.after_kind!==last.kind||next.after_row!==last.row_number||(cursor&&!ordered(cursor,next))))throw new Error('report_invalid');
    cursor=next??undefined;
    if(rows.size>400000)throw new Error('report_invalid');
  }while(cursor);
  return {report:first!,rows};
}

const COUNT_KEYS=['total','succeeded','failed','pending','duplicates_rejected','no_list_price'] as const;
function counts(value:unknown):Counts{
  if(!value||typeof value!=='object')throw new Error('report_invalid');
  const c=value as Counts;
  if(COUNT_KEYS.some(k=>!Number.isSafeInteger(c[k])||c[k]<0)||c.total!==c.succeeded+c.failed+c.pending||c.duplicates_rejected>c.failed||c.no_list_price>c.succeeded)throw new Error('report_invalid');
  const existing=c.existing===undefined?0:c.existing;
  if(!Number.isSafeInteger(existing)||existing<0||existing>c.succeeded)throw new Error('report_invalid');
  return {...Object.fromEntries(COUNT_KEYS.map(k=>[k,c[k]])),existing} as Counts;
}
function declaredOf(value:unknown):Record<ImportKind,number|null>{
  const v=(value&&typeof value==='object'?value:{}) as Record<string,unknown>;
  return Object.fromEntries(KINDS.map(k=>{const n=v[k];if(n!==undefined&&n!==null&&(!Number.isSafeInteger(n)||(n as number)<0))throw new Error('report_invalid');return [k,typeof n==='number'?n:null];})) as Record<ImportKind,number|null>;
}
export function parseReport(value:unknown):Report{
  if(!value||typeof value!=='object')throw new Error('report_invalid');const v=value as Report;
  if(!['open','sealed','completed'].includes(v.status)||!v.by_kind||!Array.isArray(v.rows)||v.rows.length>100)throw new Error('report_invalid');
  const total=counts(v),by_kind=Object.fromEntries(KINDS.map(k=>[k,counts(v.by_kind[k])])) as Record<ImportKind,Counts>;
  if([...COUNT_KEYS,'existing' as const].some(k=>KINDS.reduce((n,kind)=>n+by_kind[kind][k],0)!==total[k]))throw new Error('report_invalid');
  const rows=v.rows.map(r=>{
    if(!r||!KINDS.includes(r.kind)||!validRowNumber(r.row_number)||!['pending','succeeded','failed','erased'].includes(r.status)||!['client','server'].includes(r.origin))throw new Error('report_invalid');
    return {kind:r.kind,row_number:r.row_number,status:r.status,reason_key:r.reason_key===null?null:safeReason(r.reason_key),origin:r.origin};
  });
  const last=rows.at(-1),next=v.next;
  if(next!==null&&(!next||!last||next.after_kind!==last.kind||next.after_row!==last.row_number))throw new Error('report_invalid');
  return {...total,status:v.status,declared:declaredOf(v.declared),by_kind,rows,next:next?{after_kind:next.after_kind,after_row:next.after_row}:null};
}

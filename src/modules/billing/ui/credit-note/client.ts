import { api,HttpError,type Me } from '../../../../web/api';
import { canOpenPage } from '../../../../web/access';
import { isIsoDate } from '../../../../shared/time';
import { validId,validCurrency } from '../client';
import { minor,reasonCode,intentValid,previewValid,noteMatches } from './validation';
import type { Choices,InvoiceChoice,Intent,Preview,Note,Receipt,Reason } from './types';
const bad=()=>new HttpError(500,'internal'),invalid=()=>new HttpError(400,'validation'),conflict=()=>new HttpError(409,'conflict');
const guard=(me:Me)=>{if(!canOpenPage(me,'creditNote'))throw new HttpError(403,'forbidden');};
const idPath=(id:string)=>{if(!validId(id))throw invalid();return encodeURIComponent(id);};
const uuid=(v:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
export const CREDIT_CONFLICTS:Readonly<Record<string,string>>={"preview changed; preview again":"تغيرت بيانات المعاينة. أعد المعاينة قبل التأكيد.","preview expired; preview again":"انتهت صلاحية المعاينة. أعد المعاينة قبل التأكيد.","correction accounting period locked":"الفترة المحاسبية مغلقة. لا يمكن ترحيل التصحيح.","accounting period locked or original missing":"تعذر عكس القيد. تحقق من الفترة المحاسبية والقيد الأصلي.","creditable balance exceeded":"المبلغ يتجاوز الرصيد المتاح للإشعار الدائن أو تعذر التحقق من الرصيد. راجع الفاتورة.","credit note replay differs":"تختلف بيانات إعادة الطلب عن الطلب الأصلي. راجع السجل المحاسبي قبل إنشاء طلب آخر.","invoice void replay differs":"تختلف بيانات إعادة طلب الإلغاء عن الطلب الأصلي. راجع السجل المحاسبي.","invoice has a credit dependency":"لا يمكن إلغاء الفاتورة لوجود إشعار دائن أو استخدام لرصيد مرتبط بها.","invoice already refunded":"لا يمكن إصدار الإشعار الدائن لوجود رد نقدي سابق للفاتورة.","credit note facts differ":"تغيرت بيانات الإشعار الدائن أو حالته. أعد تحميل البيانات."};
export const CREDIT_RECORD_CONFLICT='تعذر إكمال العملية بسبب تعارض في السجل. راجع الحالة وأعد المعاينة قبل المحاولة.';
async function request<T>(method:string,path:string,body:unknown,signal:AbortSignal):Promise<T>{try{return await api<T>(method,path,body,signal,CREDIT_CONFLICTS);}catch(e){if(e instanceof HttpError){if(e.status===403)throw new HttpError(403,e.code==='csrf'?'csrf':'forbidden');if(e.status===404)throw new HttpError(404,'not_found');if(e.status===409)throw new HttpError(409,'conflict',undefined,e.safeConflictMessage??CREDIT_RECORD_CONFLICT);if(e.status===400)throw invalid();}throw e;}}
const validChoice=(r:InvoiceChoice)=>!!r&&validId(r.id)&&validId(r.family_id)&&(r.family_name===null||typeof r.family_name==='string')&&['open','partial','paid'].includes(r.status)&&(r.currency===null||validCurrency(r.currency))&&(r.total===null||minor(r.total,1))&&isIsoDate(r.period_start)&&isIsoDate(r.period_end)&&r.period_start<r.period_end&&(r.draft_id===null||validId(r.draft_id))&&typeof r.void_allowed==='boolean'&&typeof r.credit_allowed==='boolean'&&(r.creditable_amount===null||minor(r.creditable_amount))&&(r.creditable_amount===null||r.total===null||r.creditable_amount<=r.total);
const validReasons=(rs:Reason[]|null)=>rs===null||Array.isArray(rs)&&rs.length>=1&&rs.length<=20&&rs.every(r=>r&&reasonCode(r.code)&&typeof r.label==='string'&&r.label.trim())&&new Set(rs.map(r=>r.code)).size===rs.length;
export async function listChoices(me:Me,signal:AbortSignal,cursor?:string):Promise<Choices>{
  guard(me);const q=new URLSearchParams({limit:'25'});if(cursor)q.set('cursor',idPath(cursor));
  const r=await request<Choices>('GET','/billing/correction-invoices?'+q,undefined,signal);
  if(!r||!Array.isArray(r.rows)||r.rows.length>25||!r.rows.every(validChoice)||new Set(r.rows.map(x=>x.id)).size!==r.rows.length||(r.next_cursor!==null&&!validId(r.next_cursor))||!validReasons(r.credit_reasons))throw bad();
  return {rows:r.rows.map(x=>({id:x.id,family_id:x.family_id,family_name:x.family_name?.trim()||null,status:x.status,currency:x.currency,total:x.total,period_start:x.period_start,period_end:x.period_end,draft_id:x.draft_id,void_allowed:x.void_allowed,credit_allowed:x.credit_allowed,creditable_amount:x.creditable_amount})),next_cursor:r.next_cursor,credit_reasons:r.credit_reasons?.map(x=>({code:x.code,label:x.label}))??null};
}
export async function getPreview(me:Me,i:Intent,row:InvoiceChoice,reasons:readonly Reason[],noteId:string|null,signal:AbortSignal):Promise<Preview>{
  guard(me);if(!intentValid(i,row,reasons)||(noteId!==null&&(i.operation!=='credit'||!validId(noteId))))throw invalid();
  const q=new URLSearchParams({operation:i.operation,amount:String(i.amount),currency:i.currency,reason_code:i.reason_code,draft_id:i.draft_id});if(noteId)q.set('credit_note_id',noteId);
  const p=await request<Preview>('GET','/billing/correction-invoices/'+idPath(i.invoice_id)+'/preview?'+q,undefined,signal);if(!previewValid(p,i,noteId))throw bad();return {...i,note_id:p.note_id,posting_date:p.posting_date,preview_token:p.preview_token,debt_reduction:p.debt_reduction,credit_amount:p.credit_amount,lines:p.lines.map(l=>({account_id:l.account_id,account_label:l.account_label,category_version_id:l.category_version_id,reverses_line_id:l.reverses_line_id,role:l.role,currency:l.currency,debit:l.debit,credit:l.credit}))};
}
export async function createNote(me:Me,i:Intent,row:InvoiceChoice,reasons:readonly Reason[],key:string,signal:AbortSignal){
  guard(me);if(i.operation!=='credit'||!intentValid(i,row,reasons)||!uuid(key))throw invalid();
  const r=await request<{credit_note_id:string}>('POST','/billing/credit-notes',{invoice_id:i.invoice_id,amount:i.amount,currency:i.currency,reason_code:i.reason_code,idempotency_key:key},signal);if(!validId(r?.credit_note_id))throw bad();return r.credit_note_id;
}
export async function readNote(me:Me,i:Intent,id:string,signal:AbortSignal):Promise<Note>{
  guard(me);const n=await request<Note>('GET','/billing/credit-notes/'+idPath(id),undefined,signal);if(!noteMatches(n,i,id))throw bad();return {id:n.id,invoice_id:n.invoice_id,currency:n.currency,amount:n.amount,reason_code:n.reason_code,status:n.status,version:n.version,debt_reduction:n.debt_reduction,credit_amount:n.credit_amount,journal_id:n.journal_id};
}
export async function cancelNote(me:Me,i:Intent,n:Note,signal:AbortSignal){
  guard(me);if(i.operation!=='credit'||!n||!noteMatches(n,i,n.id))throw invalid();if(n.status!=='draft')throw conflict();
  const r=await request<{credit_note_id:string}>('POST','/billing/credit-notes/'+idPath(n.id)+'/cancel',{},signal);if(r?.credit_note_id!==n.id)throw bad();return r.credit_note_id;
}
export async function postCorrection(me:Me,i:Intent,p:Preview,n:Note|null,signal:AbortSignal,voidKey?:string):Promise<Receipt>{
  guard(me);if(!previewValid(p,i,n?.id??null))throw invalid();
  if(i.operation==='void'){
    if(n!==null||typeof voidKey!=='string'||!uuid(voidKey))throw invalid();const r=await request<{invoice_id:string;draft_id:null}>('POST','/billing/invoice-drafts/'+idPath(i.draft_id)+'/void',{reason_code:i.reason_code,preview_token:p.preview_token,idempotency_key:voidKey},signal);
    if(r?.invoice_id!==i.invoice_id||r.draft_id!==null)throw bad();return {operation:'void',invoice_id:r.invoice_id};
  }
  if(!n||!noteMatches(n,i,n.id))throw invalid();if(n.status!=='draft')throw conflict();
  const r=await request<{credit_note_id:string;debt_reduction:number;credit_amount:number;journal_id:string}>('POST','/billing/credit-notes/'+idPath(n.id)+'/confirm',{preview_token:p.preview_token},signal);
  if(r?.credit_note_id!==n.id||!validId(r.journal_id)||!minor(r.debt_reduction)||!minor(r.credit_amount)||r.debt_reduction!==p.debt_reduction||r.credit_amount!==p.credit_amount)throw bad();
  return {operation:'credit',credit_note_id:r.credit_note_id,debt_reduction:r.debt_reduction,credit_amount:r.credit_amount,journal_id:r.journal_id};
}

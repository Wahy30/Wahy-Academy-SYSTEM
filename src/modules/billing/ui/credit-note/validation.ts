import { validCurrency,validId } from '../client';
import { isIsoDate } from '../../../../shared/time';
import type { InvoiceChoice,Intent,Preview,Reason,Note } from './types';
export const minor=(v:unknown,min=0):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&!Object.is(v,-0);
export const reasonCode=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9_]{1,64}$/.test(v);
export const VOID_REASONS:readonly Reason[]=[{code:'correction',label:'تصحيح'},{code:'duplicate',label:'تكرار'},{code:'service_cancelled',label:'إلغاء الخدمة'},{code:'other',label:'سبب آخر'}];
export const reasonLabel=(code:string,reasons:readonly Reason[])=>reasons.find(r=>r.code===code)?.label??'غير متاح';
export function intentValid(i:Intent,row:InvoiceChoice,reasons:readonly Reason[]){
  if(!validId(i.invoice_id)||!validId(i.draft_id)||i.invoice_id!==row.id||i.draft_id!==row.draft_id||!validCurrency(i.currency)||i.currency!==row.currency||!minor(i.amount,1)||!minor(row.total,1)||i.amount>row.total||!reasonCode(i.reason_code))return false;
  return i.operation==='void'?row.status==='open'&&row.void_allowed&&i.amount===row.total&&VOID_REASONS.some(r=>r.code===i.reason_code):i.operation==='credit'&&row.credit_allowed&&minor(row.creditable_amount)&&i.amount<=row.creditable_amount&&reasons.some(r=>r.code===i.reason_code);
}
export const sameIntent=(a:Intent,b:Intent)=>a.operation===b.operation&&a.invoice_id===b.invoice_id&&a.draft_id===b.draft_id&&a.currency===b.currency&&a.amount===b.amount&&a.reason_code===b.reason_code;
export function previewValid(p:Preview,i:Intent,noteId:string|null){
  if(!validId(i.invoice_id)||!validId(i.draft_id)||!validCurrency(i.currency)||!minor(i.amount,1)||!reasonCode(i.reason_code)||(i.operation!=='void'&&i.operation!=='credit')||(noteId!==null&&(i.operation!=='credit'||!validId(noteId))))return false;
  if(!p||!sameIntent(p,i)||p.note_id!==noteId||!isIsoDate(p.posting_date)||typeof p.preview_token!=='string'||p.preview_token.length<16||p.preview_token.length>1024||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(p.preview_token)||!Array.isArray(p.lines)||p.lines.length<2||p.lines.length>20)return false;
  let debit=0n,credit=0n;const roles=new Set<string>(),reversed=new Set<string>();
  for(const l of p.lines){
    if(!l||!validId(l.account_id)||(l.account_label!==null&&(typeof l.account_label!=='string'||!l.account_label.trim()))||(l.category_version_id!==null&&!validId(l.category_version_id))||l.currency!==i.currency||!minor(l.debit)||!minor(l.credit)||(l.debit>0)===(l.credit>0))return false;
    debit+=BigInt(l.debit);credit+=BigInt(l.credit);
    if(i.operation==='void'){if(l.role!==null||!validId(l.reverses_line_id)||reversed.has(l.reverses_line_id))return false;reversed.add(l.reverses_line_id);}
    else{
      if(l.reverses_line_id!==null||!l.role||roles.has(l.role))return false;roles.add(l.role);
      if(l.role==='returns'){if(l.debit!==i.amount||l.credit!==0)return false;}
      else if(l.role==='receivable'){if(l.debit!==0||l.credit!==p.debt_reduction)return false;}
      else if(l.role==='family_credit'){if(l.debit!==0||l.credit!==p.credit_amount)return false;}
      else return false;
    }
  }
  if(debit!==credit||debit<=0n||debit>BigInt(Number.MAX_SAFE_INTEGER))return false;
  if(i.operation==='void')return p.debt_reduction===null&&p.credit_amount===null;
  return minor(p.debt_reduction)&&minor(p.credit_amount)&&BigInt(p.debt_reduction)+BigInt(p.credit_amount)===BigInt(i.amount)&&debit===BigInt(i.amount)&&roles.has('returns')&&(p.debt_reduction===0||roles.has('receivable'))&&(p.credit_amount===0||roles.has('family_credit'));
}
export function noteMatches(n:Note,i:Intent,id:string){return !!n&&n.id===id&&n.invoice_id===i.invoice_id&&n.currency===i.currency&&n.amount===i.amount&&n.reason_code===i.reason_code&&minor(n.version,1)&&['draft','confirmed','cancelled'].includes(n.status)&&minor(n.debt_reduction)&&minor(n.credit_amount)&&(n.status==='confirmed'?validId(n.journal_id)&&BigInt(n.debt_reduction)+BigInt(n.credit_amount)===BigInt(i.amount):n.journal_id===null&&n.debt_reduction===0&&n.credit_amount===0);}

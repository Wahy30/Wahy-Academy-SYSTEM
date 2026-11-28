// Phase H: posted ledger only. Unconfirmed, owner to confirm; reviewed by ChatGPT only.
import type { Currency } from '../../contracts/types';
import type { Ctx } from './service';
import { fields,date,sourceId,ledgerAuth } from './ledger-common';
import { currency } from './correction-common';
import { invalid,conflict } from './validation';
import { adEntryReason,historyReason,visibleAccountingReason } from './accounting-reasons';
const MAX_LINES=500,MAX_HISTORY=500;
// decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
const TOO_MANY_ROWS='النتيجة كبيرة، اختار فترة أضيق';
const KINDS=['trial_balance','income_statement','cash_movements','balances','source_totals'] as const;
type Kind=typeof KINDS[number];
interface LedgerLine {line_id:string;journal_id:string;source_type:string;source_id:string;posting_kind:string;posting_date:string;currency:Currency;account_id:string;account_code:string;account_type:string;category_code:string|null;category_version_id:string|null;debit:number;credit:number;reversal_of:string|null;original_source_type:string|null;original_source_id:string|null;reverses_line_id:string|null;receipt_paid_at:string|null;receipt_created_at:string|null;payment_deferral_reason:string|null;refund_created_at:string|null;refund_deferral_reason:string|null}
const SELECT=`SELECT l.id AS line_id,j.id AS journal_id,j.source_type,j.source_id,j.posting_kind,j.posting_date,j.currency,l.account_id,a.code AS account_code,a.account_type,c.code AS category_code,l.category_version_id,l.debit,l.credit,j.reversal_of,o.source_type AS original_source_type,o.source_id AS original_source_id,l.reverses_line_id,p.paid_at AS receipt_paid_at,p.created_at AS receipt_created_at,pd.reason_code AS payment_deferral_reason,rf.created_at AS refund_created_at,rd.reason_code AS refund_deferral_reason
 FROM journal_entries j JOIN journal_lines l ON l.entry_id=j.id JOIN ledger_accounts a ON a.id=l.account_id
 LEFT JOIN financial_category_history h ON h.id=l.category_version_id LEFT JOIN financial_categories c ON c.id=h.category_id
 LEFT JOIN journal_entries o ON o.id=j.reversal_of
 LEFT JOIN payments p ON j.source_type='payment' AND p.id=j.source_id LEFT JOIN payment_posting_deferrals pd ON pd.journal_id=j.id AND pd.payment_id=p.id LEFT JOIN refunds rf ON j.source_type='refund' AND rf.id=j.source_id LEFT JOIN refund_posting_deferrals rd ON rd.journal_id=j.id AND rd.refund_id=rf.id WHERE j.status='posted'`;
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const POSTED_LEDGER_LINES_SQL=SELECT;
export const CASH_ACCOUNT_CODES=['cash','bank','gateway'] as const;
const cash=new Set<string>(CASH_ACCOUNT_CODES),controls=new Set(['receivable','family_credit','expense_payable','salary_payable']);
function add(a:number,b:number){const n=a+b;if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||!Number.isSafeInteger(n))return conflict('ledger report total exceeds safe integer');return n;}
function revenue(l:LedgerLine){return l.account_type==='revenue'||l.account_type==='contra_revenue'?l.credit-l.debit:0;}
function expense(l:LedgerLine){return l.account_type==='expense'?l.debit-l.credit:0;}
function pnl(l:LedgerLine){return ['revenue','contra_revenue','expense'].includes(l.account_type);}
function groupKey(kind:Kind,l:LedgerLine):string|null{
  if(kind==='income_statement'&&!pnl(l)||kind==='cash_movements'&&!cash.has(l.account_code)||kind==='balances'&&!controls.has(l.account_code))return null;
  const effective=l.original_source_type??l.source_type;
  if(kind==='income_statement')return JSON.stringify([l.account_id,l.category_code,effective]);
  if(kind==='source_totals')return JSON.stringify([effective]);
  return JSON.stringify([l.account_id]);
}
interface Totals{debit:number;credit:number;revenue:number;expense:number;net_income:number;cash_in:number;cash_out:number;cash_net:number;debit_balance:number}
const totals=():Totals=>({debit:0,credit:0,revenue:0,expense:0,net_income:0,cash_in:0,cash_out:0,cash_net:0,debit_balance:0});
function accumulate(t:Totals,l:LedgerLine){
  if(!Number.isSafeInteger(l.debit)||!Number.isSafeInteger(l.credit)||l.debit<0||l.credit<0||(l.debit>0)===(l.credit>0))return conflict('invalid posted ledger line');
  t.debit=add(t.debit,l.debit);t.credit=add(t.credit,l.credit);t.revenue=add(t.revenue,revenue(l));t.expense=add(t.expense,expense(l));t.net_income=add(t.revenue,-t.expense);t.debit_balance=add(t.debit,-t.credit);
  if(cash.has(l.account_code)){t.cash_in=add(t.cash_in,l.debit);t.cash_out=add(t.cash_out,l.credit);t.cash_net=add(t.cash_in,-t.cash_out);}
}
// A positive normal balance follows the account's normal side, not its P&L contribution.
// Source totals have no account type: retain their signed debit balance. Never emit negative zero.
function normalBalance(accountType:string|null,debitBalance:number):number{
  if(debitBalance===0)return 0;
  switch(accountType){
    case 'asset':case 'expense':case 'contra_revenue':case null:return debitBalance;
    case 'liability':case 'equity':case 'revenue':return -debitBalance;
    default:return conflict('unknown ledger account type');
  }
}
interface ReportRow extends Totals{key:string;account_id:string|null;account_code:string|null;account_type:string|null;category_code:string|null;source_type:string|null;lines:LedgerLine[]}
/** All totals cover the full bounded selection, never just the current row page.
 * Posted movements only; balances are cumulative through as_of (period_end), not current subledger status.
 * Cursor is live, not a durable snapshot across requests. Narrow selection above the hard cap.
 */
export async function readLedgerReport(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const v=fields(input,['kind','period_start','period_end','currency','limit','after']),kind=v.kind as Kind,cur=currency(v.currency),end=date(v.period_end),start=v.period_start===null?null:date(v.period_start),limit=v.limit,after=v.after;
  if(!KINDS.includes(kind)||(kind==='balances')!==(start===null)||start!==null&&start>end)return invalid('invalid ledger report period or kind');
  if(typeof limit!=='number'||!Number.isSafeInteger(limit)||limit<1||limit>100||after!==null&&(typeof after!=='string'||after.length>512))return invalid('invalid ledger report page');
  const lines=(await ctx.db.prepare(SELECT+" AND j.currency=?1 AND (?2 IS NULL OR j.posting_date>=?2) AND j.posting_date<=?3 ORDER BY j.posting_date,j.id,l.id LIMIT 501").bind(cur,start,end).all<LedgerLine>()).results;
  if(lines.length>MAX_LINES)return conflict(TOO_MANY_ROWS);
  const groups=new Map<string,ReportRow>(),total=totals(),all=totals();
  for(const l of lines){
    accumulate(all,l);const key=groupKey(kind,l);if(key===null)continue;
    let r=groups.get(key);if(!r){const source=kind==='source_totals',income=kind==='income_statement';r={...totals(),key,account_id:source?null:l.account_id,account_code:source?null:l.account_code,account_type:source?null:l.account_type,category_code:income?l.category_code:null,source_type:source||income?l.original_source_type??l.source_type:null,lines:[]};groups.set(key,r);}
    accumulate(r,l);accumulate(total,l);r.lines.push(l);
  }
  if(all.debit!==all.credit)return conflict('posted ledger selection is unbalanced');
  const sorted=[...groups.values()].sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0),eligible=sorted.filter(r=>after===null||r.key>(after as string)),rows=eligible.slice(0,limit).map(r=>({...r,journal_ids:[...new Set(r.lines.map(l=>l.journal_id))],normal_balance:normalBalance(r.account_type,r.debit_balance)}));
  return {kind,currency:cur,period_start:start,period_end:end,as_of:kind==='balances'?end:null,total,balanced:true,line_count:lines.length,row_count:sorted.length,rows,next_cursor:eligible.length>limit?rows[rows.length-1]!.key:null};
}
interface JournalHeader{id:string;source_type:string;source_id:string;posting_kind:string;posting_date:string;currency:Currency;reversal_of:string|null;status:string}
const HEADER="SELECT id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status FROM journal_entries WHERE id=?1 AND status='posted'";
// Allowlisted projections only. No note/payee/description/receipt/contact fields or idempotency keys.
// These are trace references and history, not the basis of any aggregate.
const SOURCES:Record<string,{document:string;history?:string;related?:string}>={
 invoice:{document:'SELECT id,currency,total,discount_total,subtotal,period_start,period_end,due_date,status FROM invoices WHERE id=?1',history:'SELECT h.id,h.draft_id,h.version,h.status,h.invoice_id,h.reason_code,h.created_at FROM invoice_draft_history h WHERE h.draft_id=(SELECT x.draft_id FROM invoice_draft_history x WHERE x.invoice_id=?1) ORDER BY h.version LIMIT 501',related:'SELECT id,payment_id,invoice_id,amount,currency FROM payment_allocations WHERE invoice_id=?1 ORDER BY id LIMIT 501'},
 payment:{document:'SELECT id,amount,currency,paid_at,created_at,kind FROM payments WHERE id=?1',history:'SELECT id,payment_id,journal_id,original_date,posting_date,reason_code,period_lock_action_id,created_at,created_by FROM payment_posting_deferrals WHERE payment_id=?1 LIMIT 501',related:'SELECT id,payment_id,invoice_id,amount,currency FROM payment_allocations WHERE payment_id=?1 ORDER BY id LIMIT 501'},
 refund:{document:'SELECT id,payment_id,approval_id,amount,currency,reason_code,created_at FROM refunds WHERE id=?1',history:'SELECT id,payment_id,amount,currency,reason_code,created_at FROM refund_approvals WHERE id=(SELECT approval_id FROM refunds WHERE id=?1) LIMIT 501',related:'SELECT id,refund_id,journal_id,original_date,posting_date,reason_code,period_lock_action_id,created_at,created_by FROM refund_posting_deferrals WHERE refund_id=?1 LIMIT 501'},
 credit_note:{document:'SELECT id,invoice_id,amount,currency,reason_code FROM credit_notes WHERE id=?1',history:'SELECT id,version,status,debt_reduction,credit_amount,journal_id,created_at FROM credit_note_history WHERE note_id=?1 ORDER BY version LIMIT 501'},
 payment_reversal:{document:'SELECT id,payment_id,amount,currency,mode,reason_code,original_journal_id,journal_id FROM payment_reversals WHERE id=?1',history:'SELECT id,created_at FROM payment_reversal_receipts WHERE id=?1 LIMIT 501',related:'SELECT r.id,r.allocation_id,a.invoice_id,r.amount,r.currency FROM payment_allocation_reversals r JOIN payment_allocations a ON a.id=r.allocation_id WHERE r.reversal_id=?1 ORDER BY r.id LIMIT 501'},
 credit_application:{document:'SELECT id,origin_id,invoice_id,amount,currency,journal_id FROM credit_applications WHERE id=?1',related:'SELECT id,source_type,source_id,origin_id,currency,amount,created_at FROM credit_ledger WHERE id=(SELECT origin_id FROM credit_applications WHERE id=?1) LIMIT 501'},
 ad_spend:{document:'SELECT id,account_id,day,campaign_key,currency,amount,kind,source,reason_code,observation_id,observed_at FROM ad_spend_entries WHERE id=?1',history:'SELECT id,journal_id,posting_date,category_version_id,reason_code,created_at FROM ad_spend_postings WHERE id=?1 LIMIT 501',related:'SELECT id,amount,delta,previous_id,observed_at FROM ad_spend_observations WHERE id=(SELECT observation_id FROM ad_spend_entries WHERE id=?1) LIMIT 501'},
 expense:{document:'SELECT id,created_at FROM expenses WHERE id=?1',history:'SELECT id,version,status,category_code,currency,amount,expense_date,journal_id,category_version_id,posting_date,reason_code,created_at FROM expense_history WHERE expense_id=?1 ORDER BY version LIMIT 501'},
 expense_payment:{document:'SELECT id,expense_id,amount,currency,payment_date,journal_id FROM expense_payments WHERE id=?1',history:'SELECT id,version,status,category_code,currency,amount,expense_date,journal_id,category_version_id,posting_date,reason_code,created_at FROM expense_history WHERE expense_id=(SELECT expense_id FROM expense_payments WHERE id=?1) ORDER BY version LIMIT 501'},
 payroll_accrual:{document:'SELECT id,created_at FROM payroll_documents WHERE id=?1',history:'SELECT id,version,status,category_code,currency,amount,period_start,period_end,journal_id,category_version_id,posting_date,reason_code,created_at FROM payroll_history WHERE payroll_id=?1 ORDER BY version LIMIT 501'},
 payroll_payment:{document:'SELECT id,payroll_id,amount,currency,payment_date,journal_id FROM payroll_payments WHERE id=?1',history:'SELECT id,version,status,category_code,currency,amount,period_start,period_end,journal_id,category_version_id,posting_date,reason_code,created_at FROM payroll_history WHERE payroll_id=(SELECT payroll_id FROM payroll_payments WHERE id=?1) ORDER BY version LIMIT 501'}
};
export async function readLedgerJournal(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const id=sourceId(input),j=await ctx.db.prepare(HEADER).bind(id).first<JournalHeader>();if(!j)return conflict('posted journal unavailable');
  const lines=(await ctx.db.prepare(SELECT+' AND j.id=?1 ORDER BY l.id LIMIT 21').bind(id).all<LedgerLine>()).results;
  const total=totals();for(const l of lines)accumulate(total,l);
  if(lines.length<2||lines.length>20||total.debit!==total.credit)return conflict('journal lines do not reconcile');
  const original=j.reversal_of===null?null:await ctx.db.prepare(HEADER).bind(j.reversal_of).first<JournalHeader>();
  const target=original??j,spec=Object.prototype.hasOwnProperty.call(SOURCES,target.source_type)?SOURCES[target.source_type]:undefined;
  let document=spec?await ctx.db.prepare(spec.document).bind(target.source_id).first():null;
  let history=spec?.history?(await ctx.db.prepare(spec.history).bind(target.source_id).all()).results:[];
  const related=spec?.related?(await ctx.db.prepare(spec.related).bind(target.source_id).all()).results:[];
  if(history.length>MAX_HISTORY||related.length>MAX_HISTORY)return conflict(TOO_MANY_ROWS);
  if(target.source_type==='expense'||target.source_type==='expense_payment')history=history.map(h=>({...h,reason_code:historyReason('expense',h.status,h.reason_code)}));
  if(target.source_type==='payroll_accrual'||target.source_type==='payroll_payment')history=history.map(h=>({...h,reason_code:historyReason('payroll',h.status,h.reason_code)}));
  if(target.source_type==='ad_spend'){if(document)document={...document,reason_code:adEntryReason(document.kind,document.source,document.reason_code)};history=history.map(h=>({...h,reason_code:visibleAccountingReason('ad_defer',h.reason_code)}));}
  return {journal:j,original,lines,total,source:{source_type:target.source_type,source_id:target.source_id,available:document!==null,document,history,related}};
}

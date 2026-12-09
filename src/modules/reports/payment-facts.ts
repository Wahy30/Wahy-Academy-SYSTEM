// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Internal fictional pilot facts only (CAC_LTV_DECISIONS.md §§2,4, simplified by Main).
// No provenance/completeness, reconciliation, frozen membership or disclosure certification.
// Money logic reviewed by ChatGPT only, not an independent human review.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { CURRENCIES,type Currency } from '../../contracts/types';
import { cairoToday } from '../../shared/time';
import { CASH_ACCOUNT_CODES } from '../billing/ledger-reports';
import { FAMILY_ROOTS_CTE } from './acquisition';

export interface FirstPaymentFact{family_root_id:string;currency:Currency;payment_id:string;paid_at:string;amount_minor:number}
export interface NetCashFact{family_root_id:string;currency:Currency;net_cash_minor:number}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// F02: new acquisition is first across all native currencies, not first per currency (LTV stays per currency).
// An equal earliest instant in different currencies is ambiguous; do not resolve it by arbitrary payment ID.
export function firstNativeCurrencyPayments(first:readonly FirstPaymentFact[]):FirstPaymentFact[]{
  const roots=new Map<string,{payment:FirstPaymentFact;ambiguous:boolean}>();
  for(const f of first){
    const old=roots.get(f.family_root_id);
    if(!old||f.paid_at<old.payment.paid_at){roots.set(f.family_root_id,{payment:f,ambiguous:false});continue;}
    if(f.paid_at!==old.payment.paid_at)continue;
    if(f.currency!==old.payment.currency)old.ambiguous=true;
    else if(f.payment_id<old.payment.payment_id)old.payment=f;
  }
  return [...roots.values()].filter(r=>!r.ambiguous).map(r=>r.payment);
}
const conflict=(message:string):never=>{throw new ApiError('conflict',message,'report_data_inconsistent');};
function cutoff(iso:string):[string,string]{
  const at=new Date(iso);
  if(typeof iso!=='string'||!Number.isFinite(at.getTime())||at.toISOString()!==iso||!/^\d{4}-/.test(iso))throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', 'cutoff');
  return [iso,cairoToday(new Date(at.getTime()-1))];
}
// Both actual observation time and the Cairo posting day must be before the exclusive cutoff.
const posted="j.status='posted' AND j.reversal_of IS NULL AND j.posted_at<?1 AND j.posting_date<=?2";
const original="j.source_type='payment' AND j.posting_kind='record'";
const correction="j.source_type='payment_reversal' AND j.posting_kind='cash_correction'";
const postedRefund="j.source_type='refund' AND j.posting_kind='refund'";
const currency="p.currency IN ('USD','EGP')";
const correctionLink="r.journal_id=j.id AND r.id=j.source_id AND r.currency=j.currency AND r.mode='cash_correction'";
const originalLink="p.id=j.source_id AND p.currency=j.currency AND p.kind='payment'";
import { cashCorrectedExists } from './cash-corrected';
const firstSql=FAMILY_ROOTS_CTE+`,
 ranked AS (
 SELECT m.family_id AS family_root_id,p.currency,p.id AS payment_id,p.paid_at,p.amount AS amount_minor,
 ROW_NUMBER() OVER (PARTITION BY m.family_id,p.currency ORDER BY p.paid_at,p.id) AS rn
 FROM payments p LEFT JOIN family_roots m ON m.id=p.family_id
 JOIN journal_entries j ON ${originalLink} AND ${original} AND ${posted}
 WHERE p.deleted_at IS NULL AND ${currency} AND typeof(p.amount)='integer' AND p.amount BETWEEN 1 AND 9007199254740991
 AND p.paid_at<?1 AND length(p.paid_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',p.paid_at) IS p.paid_at
 AND (SELECT COUNT(*) FROM journal_entries x WHERE x.source_type='payment' AND x.source_id=p.id AND x.status='posted' AND x.reversal_of IS NULL AND x.posted_at<?1 AND x.posting_date<=?2)=1
 AND NOT ${cashCorrectedExists(posted)}
 )
 SELECT family_root_id,currency,payment_id,paid_at,amount_minor FROM ranked WHERE rn=1 ORDER BY family_root_id,currency`;
function checkRoot(row:{family_root_id:string;currency:Currency}){
  if(!row.family_root_id||!CURRENCIES.includes(row.currency))conflict('payment family lineage or currency unavailable');
}
export async function firstQualifyingPayments(db:D1Database,cutoffIso:string):Promise<FirstPaymentFact[]>{
  const {results}=await db.prepare(firstSql).bind(...cutoff(cutoffIso)).all<FirstPaymentFact>();
  for(const r of results){checkRoot(r);if(!Number.isSafeInteger(r.amount_minor)||r.amount_minor<1)conflict('report amount exceeds safe range');}
  return results;
}
// Include original receipt cash even if later corrected: the posted correction offsets it once.
// Linked refunds are the authoritative posted refund representation; never add legacy refund rows again.
// عكس إلغاء المرتجع (journal_reversal لقيد refund) بيرجع النقد — القيد الأصلي بيفضل وعكسه بيظهر في نافذته (قرار المنسق 5:08:31 م).
// Posted ledger history is not discarded merely because a payment row was soft-deleted.
const netSql=FAMILY_ROOTS_CTE+`,
 customer_journals AS (
 SELECT j.id,p.family_id,j.currency FROM journal_entries j JOIN payments p ON ${originalLink} WHERE ${original} AND ${posted}
 UNION ALL
 SELECT j.id,p.family_id,j.currency FROM journal_entries j JOIN refunds r ON r.id=j.source_id AND r.currency=j.currency
 JOIN payments p ON p.id=r.payment_id AND p.currency=r.currency AND p.kind='payment' WHERE ${postedRefund} AND ${posted}
 UNION ALL
 SELECT j.id,p.family_id,j.currency FROM journal_entries j JOIN payment_reversals r ON ${correctionLink}
 JOIN payment_reversal_receipts s ON s.id=r.id JOIN payments p ON p.id=r.payment_id AND p.currency=r.currency AND p.kind='payment'
 WHERE ${correction} AND ${posted}
 UNION ALL
 SELECT j.id,p.family_id,j.currency FROM journal_entries j JOIN journal_entries o ON o.id=j.reversal_of AND o.source_type='refund'
 JOIN refunds r ON r.id=o.source_id JOIN payments p ON p.id=r.payment_id AND p.currency=r.currency AND p.kind='payment'
 WHERE j.source_type='journal_reversal' AND j.status='posted' AND j.currency=o.currency AND j.posted_at<?1 AND j.posting_date<=?2 AND EXISTS(SELECT 1 FROM refund_cancellation_receipts rc WHERE rc.refund_id=r.id) AND (r.credit_lot_id IS NULL OR EXISTS(SELECT 1 FROM credit_lot_restores z WHERE z.refund_id=r.id))
 )
 SELECT m.family_id AS family_root_id,j.currency,CAST(SUM(l.debit-l.credit) AS TEXT) AS net_cash_minor
 FROM customer_journals j LEFT JOIN family_roots m ON m.id=j.family_id
 JOIN journal_lines l ON l.entry_id=j.id AND l.currency=j.currency JOIN ledger_accounts a ON a.id=l.account_id
 WHERE (a.is_cash_type=1 OR a.code IN (SELECT value FROM json_each(?3)))
 GROUP BY m.family_id,j.currency ORDER BY m.family_id,j.currency`;
export async function netCashByRootFamily(db:D1Database,cutoffIso:string):Promise<NetCashFact[]>{
  const params=cutoff(cutoffIso);
  try{
    const {results}=await db.prepare(netSql).bind(...params,JSON.stringify(CASH_ACCOUNT_CODES)).all<Omit<NetCashFact,'net_cash_minor'>&{net_cash_minor:string}>();
    return results.map(r=>{
      checkRoot(r);const value=Number(r.net_cash_minor);
      if(!/^-?\d+$/.test(r.net_cash_minor)||!Number.isSafeInteger(value))return conflict('report amount exceeds safe range');
      return {...r,net_cash_minor:value===0?0:value};
    });
  }catch(e){if(/integer overflow/i.test(String(e)))return conflict('report amount exceeds safe range');throw e;}
}

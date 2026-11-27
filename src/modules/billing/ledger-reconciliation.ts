// Phase B: read-only reconciliation and one-document bounded backfill. Unconfirmed, owner to confirm.
import type { Ctx } from './service';
import { invalid,conflict } from './validation';
import { fields,sourceId,ledgerAuth,guardActor,ledgerConflict } from './ledger-common';
import { legacyType,sourceEnabled,sourceIssues,stageLegacy,type LegacyIssue } from './ledger-legacy';

// D1's compound SELECT limit: do not UNION these views in SQL.
export const RECONCILIATION_VIEWS=["ledger_legacy_issues","ledger_credit_note_issues","ledger_payment_reversal_issues","ledger_credit_application_issues","ledger_credit_ledger_issues","ledger_ad_spend_issues","ledger_ad_spend_observation_issues","ledger_expense_issues","ledger_expense_payment_issues","ledger_payroll_accrual_issues","ledger_payroll_payment_issues"] as const;
const ISSUE_CODES=['invalid_source','missing','duplicate','orphan','amount_mismatch','unposted_draft','unsupported_source'] as const;
const encoder=new TextEncoder();
function binaryCompare(a:string,b:string){
  if(a===b)return 0;
  const x=encoder.encode(a),y=encoder.encode(b);
  for(let i=0;i<Math.min(x.length,y.length);i++){const d=x[i]!-y[i]!;if(d)return d;}
  return x.length-y.length;
}
function cursor(v:unknown):LegacyIssue{
  const c=fields(v,['source_type','source_id','issue']);
  if(typeof c.source_type!=='string'||!/^[a-z0-9_]{1,64}$/.test(c.source_type)||typeof c.source_id!=='string'||c.source_id.length>256||!ISSUE_CODES.includes(c.issue as LegacyIssue['issue']))return invalid('invalid reconciliation cursor');
  return {source_type:c.source_type,source_id:c.source_id,issue:c.issue as LegacyIssue['issue']};
}
/** All documents, even disabled/historical/done events; no mutation and no data outside opaque IDs/reason codes.
 * Cursor is a live view, not a stable snapshot across requests. Re-run from start before closure.
 */
export async function reconcileLedger(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const v=fields(input,['limit','after']),limit=v.limit,after=v.after===null?null:cursor(v.after);
  if(typeof limit!=='number'||!Number.isSafeInteger(limit)||limit<1||limit>100)return invalid('reconciliation limit must be 1–100');
  const pages=await Promise.all(RECONCILIATION_VIEWS.map(async view=>(await ctx.db.prepare(`SELECT source_type,COALESCE(source_id,'') AS source_id,issue FROM ${view}
    WHERE (?1 IS NULL OR (source_type,COALESCE(source_id,''),issue)>(?1,?2,?3)) ORDER BY source_type,COALESCE(source_id,''),issue LIMIT ?4`).bind(after?.source_type??null,after?.source_id??null,after?.issue??null,limit+1).all<LegacyIssue>()).results));
  const page=pages.flat().sort((a,b)=>binaryCompare(a.source_type,b.source_type)||binaryCompare(a.source_id,b.source_id)||binaryCompare(a.issue,b.issue));
  const issues=page.slice(0,limit);
  return {issues,next_cursor:page.length>limit?issues[issues.length-1]!:null};
}
/** Retry one exact authoritative document, not arbitrary journal facts. No auto-repair of drift,
 * duplicates, orphans or unsupported legacy refund payments. A19 permits a human-authorized
 * missing payment or unlinked historical refund to be explicitly deferred; other closed sources remain blocked. Caller loops missing IDs.
 */
export async function backfillLedgerSource(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fields(input,['source_type','source_id']),type=legacyType(v.source_type),id=sourceId(v.source_id);
  if(!await sourceEnabled(ctx.db,type))return conflict('legacy source disabled');
  guardActor(ctx,actor);
  const result=await stageLegacy(ctx,type,id,undefined,true);
  if(ctx.tx.pending===0)return result;
  try{await ctx.tx.commit();}catch(e){
    if(!ledgerConflict(e)&&!/billing_(payment|refund)_deferral_conflict/i.test(String(e)))throw e;
    if((await sourceIssues(ctx.db,type,id)).length===0){
      await ledgerAuth(ctx);if(!await sourceEnabled(ctx.db,type))return conflict('legacy source disabled');
      // A concurrent exact posting won. The immutable posted row is validated by stageLegacy's read-only replay path.
      return stageLegacy(ctx,type,id);
    }
    return conflict('legacy backfill conflicts with existing records');
  }
  return result;
}

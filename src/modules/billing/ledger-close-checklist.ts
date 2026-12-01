// Advisory global close checklist; existing owner-only atomic close/reopen remains authoritative.
import type { Ctx } from './service';
import { fields,ledgerAuth } from './ledger-common';
import { conflict } from './validation';
import { readPeriodState } from './ledger-periods';
import { RECONCILIATION_VIEWS,reconcileLedger } from './ledger-reconciliation';
export async function readPeriodCloseChecklist(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const v=fields(input,['period','limit','after']),state=await readPeriodState(ctx,v.period);
  const page=await reconcileLedger(ctx,{limit:v.limit,after:v.after});
  const counts=await Promise.all(RECONCILIATION_VIEWS.map(async view=>{
    const r=await ctx.db.prepare('SELECT COUNT(*) AS count FROM '+view).first<{count:number}>();
    if(!r||!Number.isSafeInteger(r.count)||r.count<0)return conflict('reconciliation count unavailable');
    return {view,count:r.count};
  }));
  let issue_count=0;for(const c of counts){issue_count+=c.count;if(!Number.isSafeInteger(issue_count))return conflict('reconciliation count exceeds safe integer');}
  // QA-I26: payment reversals whose payment has no single posted payment journal. A separate count, so the 11-view reconciliation feed keeps its exact shape.
  const orphan=await ctx.db.prepare('SELECT COUNT(*) AS count FROM ledger_payment_reversal_original_issues').first<{count:number}>();
  if(!orphan||!Number.isSafeInteger(orphan.count)||orphan.count<0)return conflict('reconciliation count unavailable');
  issue_count+=orphan.count;
  const drafts=await ctx.db.prepare("SELECT COUNT(*) AS count FROM journal_entries WHERE status='draft'").first<{count:number}>();
  if(!drafts||!Number.isSafeInteger(drafts.count)||drafts.count<0)return conflict('draft journal count unavailable');
  const draft_journal_ids=(await ctx.db.prepare("SELECT id FROM journal_entries WHERE status='draft' ORDER BY id LIMIT 100").all<{id:string}>()).results.map(j=>j.id);
  return {...state,scope:'global' as const,issue_count,counts,orphan_payment_reversal_count:orphan.count,draft_journal_count:drafts.count,draft_journal_ids,draft_journal_ids_truncated:drafts.count>100,ready:issue_count===0&&drafts.count===0&&page.issues.length===0,can_close:!state.locked&&ctx.auth.principal.kind==='user'&&ctx.auth.principal.role==='owner'&&issue_count===0&&drafts.count===0&&page.issues.length===0,can_reopen:state.locked&&ctx.auth.principal.kind==='user'&&ctx.auth.principal.role==='owner',...page};
}

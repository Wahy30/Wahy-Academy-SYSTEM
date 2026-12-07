// Advisory global close checklist; existing owner-only atomic close/reopen remains authoritative.
import type { Ctx } from './service';
import { fields,ledgerAuth } from './ledger-common';
import { conflict } from './validation';
import { readPeriodState } from './ledger-periods';
import { RECONCILIATION_VIEWS,reconcileLedger } from './ledger-reconciliation';
import { periodDraftJournalCount,periodIssueCount } from './ledger-period-issues';
export async function readPeriodCloseChecklist(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx,false,false,true);const v=fields(input,['period','limit','after']),state=await readPeriodState(ctx,v.period);
  const page=await reconcileLedger(ctx,{limit:v.limit,after:v.after});
  // أداء: كل العدّادات + المسودات في batch واحد (رحلة D1 واحدة) بدل ١٥ رحلة.
  const batched=await ctx.db.batch([
    // العدّاد بيخصم البنود المقبولة عشان الشاشة تطابق حارس الإقفال بالحرف (قرار المنسق ٧ ديسمبر ٢٠٢٦).
    ...RECONCILIATION_VIEWS.map(view=>ctx.db.prepare('SELECT COUNT(*) AS count FROM '+view+' v WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a WHERE a.source_type=v.source_type AND a.source_id=v.source_id AND a.issue=v.issue)')),
    ctx.db.prepare("SELECT COUNT(*) AS count FROM journal_entries WHERE status='draft'"),
    ctx.db.prepare("SELECT id FROM journal_entries WHERE status='draft' ORDER BY id LIMIT 100"),
    // البند المقبول بيختفي من قايمة المعلّق، بس بيفضل ظاهر بمين ومتى والسبب (قرار المنسق ٧ ديسمبر ٢٠٢٦) —
    // آخر ٥٠ قبول، والزيادة عليها معروض عليها accepted_truncated.
    ctx.db.prepare('SELECT source_type,source_id,issue,reason,created_by,created_at FROM ledger_reconciliation_acceptances ORDER BY created_at DESC,id DESC LIMIT 51'),
  ]);
  const countRows=batched.slice(0,RECONCILIATION_VIEWS.length).map(r=>(r.results?.[0]??null) as {count:number}|null);
  const counts=RECONCILIATION_VIEWS.map((view,i)=>{
    const r=countRows[i];
    if(!r||!Number.isSafeInteger(r.count)||r.count<0)throw conflict('reconciliation count unavailable');
    return {view,count:r.count};
  });
  let issue_count=0;for(const c of counts){issue_count+=c.count;if(!Number.isSafeInteger(issue_count))return conflict('reconciliation count exceeds safe integer');}
  const drafts=(batched[RECONCILIATION_VIEWS.length]?.results?.[0]??null) as {count:number}|null;
  if(!drafts||!Number.isSafeInteger(drafts.count)||drafts.count<0)return conflict('draft journal count unavailable');
  const draft_journal_ids=((batched[RECONCILIATION_VIEWS.length+1]?.results??[]) as {id:string}[]).map(j=>j.id);
  const accepted=((batched[RECONCILIATION_VIEWS.length+2]?.results??[]) as {source_type:string;source_id:string;issue:string;reason:string;created_by:string;created_at:string}[]);
  // issue_count = حالة الدفاتر دلوقتي (كل الداتا). issue_count_at_close = الرقم المتجمّد في صف الإقفال (null لشهر مفتوح أو قفل قديم مش مسجّل).
  // العدّاد العام (issue_count/counts/global_ready) للعرض؛ الفيتو (ready/can_close) على فترة الشهر المطلوب.
  // قرار المنسق ٧ ديسمبر ٢٠٢٦: ready بقى على نطاق الفترة زي can_close بالحرف (كان عام فبيطلع false مع can_close:true
  // في نفس الرد، وده تناقض بيوصل للشاشة)؛ حالة الدفاتر كلها بقت في global_ready الاسم الصريح.
  const periodIssues=await periodIssueCount(ctx,state.period),periodDrafts=await periodDraftJournalCount(ctx,state.period);
  return {...state,scope:'period' as const,issue_count,issue_count_at_close:state.closed_issue_count??null,counts,draft_journal_count:drafts.count,draft_journal_ids,draft_journal_ids_truncated:drafts.count>100,period_issue_count:periodIssues,period_draft_journal_count:periodDrafts,global_ready:issue_count===0&&drafts.count===0,accepted_issues:accepted.slice(0,50),accepted_truncated:accepted.length>50,ready:!state.locked&&periodIssues===0&&periodDrafts===0,can_close:!state.locked&&ctx.auth.principal.kind==='user'&&ctx.auth.principal.role==='owner'&&periodIssues===0&&periodDrafts===0,can_reopen:state.locked&&ctx.auth.principal.kind==='user'&&ctx.auth.principal.role==='owner',...page};
}

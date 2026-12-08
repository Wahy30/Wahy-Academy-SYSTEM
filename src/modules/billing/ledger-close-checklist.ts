// Advisory global close checklist; existing owner-only atomic close/reopen remains authoritative.
import type { Ctx } from './service';
import { fields,ledgerAuth } from './ledger-common';
import { conflict } from './validation';
import { readPeriodState } from './ledger-periods';
import { RECONCILIATION_VIEWS,reconcileLedger } from './ledger-reconciliation';
import { periodDraftJournalCount,periodIssueCount } from './ledger-period-issues';
import { DOCUMENT_REF_SQL,lastRecomputeAt,periodRecomputeAt } from './reconciliation-issues-store';
import { issueDay } from './ledger-issue-day';
/** استعلام عدّادات البنود المجمّع (١٣ view في استعلام واحد). مُصدَّر عشان تستات الحقن تشاور عليه بالاسم مش بالنص. */
export const ISSUE_COUNTS_SQL = `SELECT CASE
      WHEN source_type IN ('invoice','payment','refund','allocation') THEN 'ledger_legacy_issues'
      WHEN source_type='payment_reversal' AND issue='orphan' THEN 'ledger_payment_reversal_original_issues'
      WHEN source_type='payment_reversal' THEN 'ledger_payment_reversal_issues'
      WHEN source_type='credit_note' THEN 'ledger_credit_note_issues'
      WHEN source_type='credit_application' THEN 'ledger_credit_application_issues'
      WHEN source_type='credit_ledger' THEN 'ledger_credit_ledger_issues'
      WHEN source_type='ad_spend' THEN 'ledger_ad_spend_issues'
      WHEN source_type='ad_spend_observation' THEN 'ledger_ad_spend_observation_issues'
      WHEN source_type='expense' THEN 'ledger_expense_issues'
      WHEN source_type='expense_payment' THEN 'ledger_expense_payment_issues'
      WHEN source_type='payroll_accrual' THEN 'ledger_payroll_accrual_issues'
      WHEN source_type='payroll_payment' THEN 'ledger_payroll_payment_issues'
      WHEN source_type='refund_cancellation' THEN 'refund_cancellation_issues'
      ELSE NULL END AS view, COUNT(*) AS count
      FROM reconciliation_issues WHERE accepted=0 GROUP BY 1`;
export async function readPeriodCloseChecklist(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx,false,false,true);const v=fields(input,['period','limit','after']),state=await readPeriodState(ctx,v.period);
  const page=await reconcileLedger(ctx,{limit:v.limit,after:v.after,period:state.period});
  // أداء: كل العدّادات + المسودات في batch واحد (رحلة D1 واحدة) بدل ١٥ رحلة.
  const batched=await ctx.db.batch([
    // العدّاد بيخصم البنود المقبولة عشان الشاشة تطابق حارس الإقفال بالحرف (قرار المنسق ٧ ديسمبر ٢٠٢٦).
    // قرار الأب ٧ ديسمبر ٢٠٢٦: الـ١٣ عدّاد بقوا استعلام واحد على جدول البنود (GROUP BY على اسم الـview).
    // UNION ALL للـ١٣ view مرفوض في D1 («too many terms in compound SELECT»)، والجدول محدّث قبل القراءة
    // بـ`recomputeIfStale` جوه `reconcileLedger`. التقسيم بالمصدر: كل view ليها مصدر واحد،
    // وview الأصلي للمرتجع بيتفرّق بـissue='orphan'.
    ctx.db.prepare(ISSUE_COUNTS_SQL),
    ctx.db.prepare("SELECT COUNT(*) AS count FROM journal_entries WHERE status='draft'"),
    ctx.db.prepare("SELECT id FROM journal_entries WHERE status='draft' ORDER BY id LIMIT 100"),
    // البند المقبول بيختفي من قايمة المعلّق، بس بيفضل ظاهر بمين ومتى والسبب (قرار المنسق ٧ ديسمبر ٢٠٢٦) —
    // آخر ٥٠ قبول، والزيادة عليها معروض عليها accepted_truncated.
    // قرار الأب ٧ ديسمبر ٢٠٢٦: السجل ده **بتاع الشهر المطلوب** بس. قبل كده كان عام، فسبعة قبولات ظهرت تحت
    // ٢٤ شهر (حتى ٢٠٢٥-٠١ اللي مفيهاش حركة) والرقم فوق البانل بيقول صفر — رقم مش مطابق لتفاصيله.
    // الفلتر: يوم المستند بنفس تعبير `issueDay` اللي بيحكم البند والعدّاد (مصدر واحد، فلتر واحد).
    // قرار الأب ٧ ديسمبر ٢٠٢٦: عمود «مين وامتى» كان بيعرض معرّف داخلي (`01M96…`) — ممنوع معرّف داخلي في نص للمستخدم.
    // الاسم بيتقرا من `users` بنفس المصدر، والكاتب اللي مش مستخدم بيظهر «النظام».
    // 0204 (٨ ديسمبر ٢٠٢٦): السبب بقى **لكل كود** مش للمرساة. القايمة بقت صف لكل (مستند+كود) من
    // `ledger_reconciliation_acceptance_codes`، والسبب COALESCE بترتيب: عمود السبب الجديد (0204) ←
    // صف سجل المراجعة اللي القبول القديم كتبه (`entity_id='<مرساة>:<كود>'`، ledger-reconciliation.ts) ←
    // سبب المرساة (شكل الـbackfill بتاع 0193 وقبول ما قبل 0193). القراءة بس، مفيش كتابة ولا ترحيل صفوف.
    ctx.db.prepare(`SELECT i.source_type,i.source_id,c.code AS issue,
      COALESCE(c.reason,(SELECT json_extract(l.after_json,'$.reason') FROM audit_log l WHERE l.entity='ledger_reconciliation_acceptance_codes' AND l.action='create' AND l.entity_id=c.acceptance_id||':'||c.code ORDER BY l.at DESC,l.id DESC LIMIT 1),i.reason) AS reason,
      c.created_by,c.created_at,${DOCUMENT_REF_SQL} AS document_ref,
      CASE WHEN c.created_by LIKE 'user:%' THEN COALESCE((SELECT u.name FROM users u WHERE u.id=substr(c.created_by,6)),'مستخدم') ELSE 'النظام' END AS actor_name,
      -- تصحيح السبب append-only (قرار أحمد ٧ ديسمبر ٢٠٢٦): أحدث صف reason_correction على نفس القبول.
      (SELECT l.after_json FROM audit_log l WHERE l.entity='ledger_reconciliation_acceptances' AND l.action='reason_correction' AND l.entity_id=i.id ORDER BY l.at DESC,l.id DESC LIMIT 1) AS correction_json
      FROM ledger_reconciliation_acceptance_codes c JOIN ledger_reconciliation_acceptances i ON i.id=c.acceptance_id
      WHERE substr(${issueDay},1,7)=?1 ORDER BY c.created_at DESC,c.code LIMIT 51`).bind(state.period),
    // قرار الأب ٧ ديسمبر ٢٠٢٦: القبول اليتيم (قبول لمستند مالوش أي بند مطابقة دلوقتي — البند اتصلح بعد القبول)
    // لازم يبقى له سطح. عدّاد واحد في الـchecklist اللي المالك بيقراه، مش تحذير في اللوج محدش بيشوفه.
    // العدّاد على مستوى **المستند** مش الكود: صف القبول بيحمل كود العيلة (`amount_mismatch`) اللي مش بيطابق
    // أي كود دقيق بعد 0192، فالعدّ على الكود كان هيعدّ كل القبولات.
    ctx.db.prepare(`SELECT COUNT(*) AS c FROM ledger_reconciliation_acceptances a
      WHERE NOT EXISTS(SELECT 1 FROM reconciliation_issues i WHERE i.source_type=a.source_type AND i.source_id=a.source_id)`),
    // قرار الأب ٨ ديسمبر ٢٠٢٦ (١ب): بند اتكشف **بعد** ما شهره اتقفل لازم يبقى له سطح في أول شهر مفتوح،
    // ويفضل ظاهر لحد ما يتحل أو يتقبل بسبب مسجل. السطح ده قراءة بس — الفيتو (ready/can_close) والحارس
    // على فترة البند زي ما هما (0185/0190: مفيش توسيع للحارس). الشرط: الشهر المطلوب = أول شهر بعد آخر
    // شهر مقفول، والبند غير مقبول وفترة مستنده ≤ آخر شهر مقفول.
    ctx.db.prepare(`SELECT r.source_type,r.source_id,r.issue,r.period_key,${DOCUMENT_REF_SQL} AS document_ref
      FROM reconciliation_issues r
      WHERE r.accepted=0 AND r.period_key IS NOT NULL AND r.period_key < ?1
        AND r.period_key <= COALESCE((SELECT MAX(period) FROM ledger_effective_period_locks),'')
        AND ?1 = strftime('%Y-%m',date(COALESCE((SELECT MAX(period) FROM ledger_effective_period_locks),'0000-01')||'-01','+1 month'))
      ORDER BY r.period_key DESC,r.source_id LIMIT 51`).bind(state.period),
  ]);
  const countRows=((batched[0]?.results??[]) as {view:string|null;count:number}[]);
  // صف مش سليم (null أو عدّاد مش عدد صحيح غير سالب) = قراءة فاسدة؛ بنرفض بدل ما نعتبرها صفر.
  if(countRows.some(r=>!r||typeof r!=='object'||!Number.isSafeInteger((r as {count:unknown}).count)||(r as {count:number}).count<0))throw conflict('reconciliation count unavailable');
  // مصدر مش معروف لأي view = صف مالوش تقسيم؛ بنرفض بدل ما نخفيه من العدّاد (fail-forward لصفر).
  const unknownView=countRows.find(r=>(r.view===null||r.view===undefined)&&typeof r.count==='number'&&r.count>0);
  if(unknownView)throw conflict('reconciliation count unavailable');
  // view مش من الـ١٣: صفه مش بيتحسب في الإجمالي لو سيبناها — بنرفض بدل ما الرقم يطلع ناقص.
  const knownViews:ReadonlySet<string>=new Set<string>(RECONCILIATION_VIEWS);
  if(countRows.some(r=>typeof r.view==='string'&&!knownViews.has(r.view)))throw conflict('reconciliation count unavailable');
  const countByView=new Map(countRows.filter(r=>typeof r.view==='string').map(r=>[r.view as string,r.count]));
  // view من غير صفوف = صفر، مش «مش متاح».
  const counts=RECONCILIATION_VIEWS.map((view)=>{
    const count=countByView.get(view)??0;
    if(!Number.isSafeInteger(count)||count<0)throw conflict('reconciliation count unavailable');
    return {view,count};
  });
  let issue_count=0;for(const c of counts){issue_count+=c.count;if(!Number.isSafeInteger(issue_count))return conflict('reconciliation count exceeds safe integer');}
  const drafts=(batched[1]?.results?.[0]??null) as {count:number}|null;
  if(!drafts||!Number.isSafeInteger(drafts.count)||drafts.count<0)return conflict('draft journal count unavailable');
  const draft_journal_ids=((batched[2]?.results??[]) as {id:string}[]).map(j=>j.id);
  const accepted=((batched[3]?.results??[]) as {source_type:string;source_id:string;issue:string;reason:string;created_by:string;created_at:string;document_ref:string|null;actor_name:string}[]);
  const postClose=((batched[5]?.results??[]) as {source_type:string;source_id:string;issue:string;period_key:string;document_ref:string|null}[]);
  const orphanRow=(batched[4]?.results?.[0]??null) as {c:number}|null;
  if(!orphanRow||!Number.isSafeInteger(orphanRow.c)||orphanRow.c<0)return conflict('orphan acceptance count unavailable');
  // issue_count = حالة الدفاتر دلوقتي (كل الداتا). issue_count_at_close = الرقم المتجمّد في صف الإقفال (null لشهر مفتوح أو قفل قديم مش مسجّل).
  // العدّاد العام (issue_count/counts/global_ready) للعرض؛ الفيتو (ready/can_close) على فترة الشهر المطلوب.
  // قرار المنسق ٧ ديسمبر ٢٠٢٦: ready بقى على نطاق الفترة زي can_close بالحرف (كان عام فبيطلع false مع can_close:true
  // في نفس الرد، وده تناقض بيوصل للشاشة)؛ حالة الدفاتر كلها بقت في global_ready الاسم الصريح.
  const periodIssues=await periodIssueCount(ctx,state.period),periodDrafts=await periodDraftJournalCount(ctx,state.period);
  // قرار الأب ٧ ديسمبر ٢٠٢٦: الفترة المقفولة رقمها مجمّد ومش بيتحسب من جديد عند الفتح — بنقول آخر إعادة حساب إمتى.
  const frozen=state.locked,recomputed_at=frozen?await periodRecomputeAt(ctx.db,state.period):await lastRecomputeAt(ctx.db);
  return {...state,scope:'period' as const,frozen,recomputed_at,issue_count,issue_count_at_close:state.closed_issue_count??null,counts,draft_journal_count:drafts.count,draft_journal_ids,draft_journal_ids_truncated:drafts.count>100,period_issue_count:periodIssues,period_draft_journal_count:periodDrafts,global_ready:issue_count===0&&drafts.count===0,accepted_issues:accepted.slice(0,50),accepted_truncated:accepted.length>50,post_close_issues:postClose.slice(0,50),post_close_truncated:postClose.length>50,orphan_acceptances:orphanRow.c,ready:!state.locked&&periodIssues===0&&periodDrafts===0,can_close:!state.locked&&ctx.auth.principal.kind==='user'&&ctx.auth.principal.role==='owner'&&periodIssues===0&&periodDrafts===0,can_reopen:state.locked&&ctx.auth.principal.kind==='user'&&ctx.auth.principal.role==='owner',...page};
}

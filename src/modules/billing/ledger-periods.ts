// Owner-only close/reopen. Unconfirmed policy; reviewed by ChatGPT only.
import { ulid } from '../../shared/ulid';
import type { Ctx } from './service';
import { invalid,conflict } from './validation';
import { fields,date,ledgerAuth,guardActor,ledgerConflict } from './ledger-common';

import { periodDraftJournalCount,periodIssueCount } from './ledger-period-issues';
import { recomputeAndVerify } from './reconciliation-issues-store';

function month(v:unknown):string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}$/.test(v))return invalid('invalid accounting period','field_invalid_format','period');
  date(v+'-01');return v;
}
const STATE_SQL=`SELECT COALESCE((SELECT MAX(version) FROM period_lock_actions WHERE period=?1),0) AS version,
  EXISTS(SELECT 1 FROM ledger_effective_period_locks WHERE period=?1) AS locked`;
export async function readPeriodState(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx,false,false,true);const period=month(input),state=await ctx.db.prepare(STATE_SQL).bind(period).first<{version:number;locked:number}>();
  if(!state)return conflict('period state unavailable','invalid_state');
  // قرار أحمد ٧ ديسمبر ٢٠٢٦: الشهر المقفول بيعرض عدّاد المشاكل اللي اتجمّد وقت الإقفال، مش العدّاد الحالي.
  const closed=await ctx.db.prepare("SELECT issue_count FROM period_lock_actions WHERE period=?1 AND action='close' ORDER BY version DESC LIMIT 1").bind(period).first<{issue_count:number|null}>();
  const closedIssueCount=closed&&Number.isSafeInteger(closed.issue_count)?closed.issue_count:null;
  return {period,version:state.version,locked:state.locked===1,closed_issue_count:closedIssueCount};
}
/** Close is global fail-closed across currently supported legacy sources, not only this month's documents.
 * Expected version and lock state cover races with a pre-existing raw version-0 lock.
 */
export async function changePeriodLock(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx,true),hasReason=!!input&&typeof input==='object'&&!Array.isArray(input)&&Object.prototype.hasOwnProperty.call(input,'reason'),
    v=fields(hasReason?(({reason:_r,...rest})=>rest)(input as Record<string,unknown>):input,['period','action','expected_version','expected_locked']),period=month(v.period),action=v.action;
  // Reopening a closed month carries a reason that goes into the audit record (owner decision Q4). The HTTP route requires it; direct service callers may omit it.
  const rawReason=hasReason?(input as Record<string,unknown>).reason:undefined;
  if(hasReason&&(action!=='reopen'||typeof rawReason!=='string'||rawReason.trim()!==rawReason||rawReason.length<3||rawReason.length>300||/[\x00-\x1f\x7f]/.test(rawReason)))return invalid('invalid period reason','field_invalid_format','reason');
  const reason=hasReason?rawReason as string:undefined;
  if((action!=='close'&&action!=='reopen')||typeof v.expected_version!=='number'||!Number.isSafeInteger(v.expected_version)||v.expected_version<0||typeof v.expected_locked!=='boolean')return invalid('invalid period action');
  const old=await ctx.db.prepare(STATE_SQL).bind(period).first<{version:number;locked:number}>();
  if(!old||old.version!==v.expected_version||(old.locked===1)!==v.expected_locked)return conflict('period changed','period_changed');
  let issuesAtClose:number|null=null;
  if(action==='close'){
    // قرار المنسق ٧ ديسمبر ٢٠٢٦: الفيتو على فترة الشهر المطلوب بس (بند شهر تاني ميوقفش الإقفال)،
    // والبند المقبول بتسوية موثّقة مبقاش بيمنع. نفس الحكم في حارس الداتابيز (ميجريشن 0185) وفي الـchecklist.
    // قرار الأب ٧ ديسمبر ٢٠٢٦: قبل الإقفال إعادة حساب كاملة متزامنة للجدول، وبعدها مقارنة بند بند بالـ13 view.
    // أي فرق = رفض الإقفال، والبصمة مش بتتحفظ — الجدول مايتقالش عليه محدّث وهو مش مطابق.
    const verify=await recomputeAndVerify(ctx.db,ctx.now);
    if(!verify.ok)return conflict('بنود المطابقة في الجدول مش مطابقة للداتابيز نفسها، فالإقفال اترفض. تحديث الصفحة مش هيحل ده — المالك يعيد حساب المطابقة للفترة قبل الإقفال.','period_table_mismatch');
    issuesAtClose=await periodIssueCount(ctx,period);
    if(issuesAtClose>0)return conflict('ledger reconciliation required before close','period_has_open_issues');
  }
  if(action==='close'&&await periodDraftJournalCount(ctx,period)>0)return conflict('unposted journals prevent close','period_has_draft_journals');
  const locked=action==='close';
  if((old.locked===1)===locked)return {period,version:old.version,locked};
  const version=old.version+1;if(!Number.isSafeInteger(version))return conflict('period version exhausted');
  guardActor(ctx,actor);
  ctx.tx.assert('SELECT 1 WHERE COALESCE((SELECT MAX(version) FROM period_lock_actions WHERE period=?1),0)=?2 AND EXISTS(SELECT 1 FROM ledger_effective_period_locks WHERE period=?1)=?3',[period,old.version,old.locked], 'period_changed');
  const id=ulid(),at=ctx.now.toISOString();
  ctx.tx.run('INSERT INTO period_lock_actions(id,period,version,action,created_at,created_by,issue_count) VALUES(?1,?2,?3,?4,?5,?6,?7)',[id,period,version,action,at,ctx.tx.actor,issuesAtClose],{entity:'period_lock_actions',entityId:id,action,before:{period,version:old.version,locked:old.locked===1},after:reason===undefined?{period,version,locked,issue_count:issuesAtClose}:{period,version,locked,reason,issue_count:issuesAtClose}});
  try{await ctx.tx.commit();}catch(e){if(ledgerConflict(e)||/ledger_period_conflict|ledger_reconciliation_conflict/i.test(String(e)))return conflict('period state or reconciliation changed','period_needs_reconciliation');throw e;}
  return {period,version,locked};
}

// Deliberately local-only fake acceptance. No network, contacts, real provider, PDF rendering or registered route.
import type { Env } from '../../worker/env';
import type { Ctx } from './booking';
import { CHILD_LEVEL_LABELS } from '../families/keys';
import { CANONICAL_FAMILY_SQL } from '../families/queries';
import { readProgressSettings,type ProgressSettings } from './progress-report-settings';
import { contentOf,type ProgressRow } from './progress-report-queries';
import { reportActor,scopedProgress,guardExistingProgress,commitProgress } from './progress-reports';
import { conflict,fields,revision,monthKey,parseContent,requireComplete } from './progress-report-validation';
import { ApiError } from '../../contracts/api';
import { CAIRO_TZ,zonedToUtc } from '../../shared/time';
import { nextMonth } from './progress-report-validation';

export interface FakeProgressIntent {key:string;reportId:string;version:number;format:ProgressSettings['format'];body:string}
type FakeResult='accepted'|'retryable'|'conflict';
export class FakeProgressAdapter{
  private readonly receipts=new Map<string,string>();
  attempts=0;
  constructor(private failRemaining=0){}
  get acceptedCount(){return this.receipts.size;}
  accept(intent:FakeProgressIntent):FakeResult{
    this.attempts++;const value=JSON.stringify(intent),prior=this.receipts.get(intent.key);
    if(prior!==undefined)return prior===value?'accepted':'conflict';
    if(this.failRemaining>0){this.failRemaining--;return 'retryable';}
    this.receipts.set(intent.key,value);return 'accepted';
  }
}
const CONTACTABLE=CANONICAL_FAMILY_SQL+' AND anonymized_at IS NULL AND contact_opt_out=0';
function referenceLabel(value:string):string{const p=value.split(':');return p[0]==='juz'?'جزء '+Number(p[1]):'سورة رقم '+Number(p[1])+'، آية '+Number(p[2]);}
export function parentProgressText(r:ProgressRow):string{
  const c=parseContent(contentOf(r));requireComplete(c);
  // Only validated month, enum label, numeric references/rating and boolean. Never teacher_notes, names, IDs, prices or money.
  const lines=['تقرير التقدم الشهري — '+monthKey(r.month),'المستوى: '+CHILD_LEVEL_LABELS[c.report_level_key!],'التقييم: '+c.rating+'/5','إتمام سورة: '+(c.surah_completed?'نعم':'لا')];
  if(c.memorized_from!==null&&c.memorized_to!==null)lines.push('الحفظ من '+referenceLabel(c.memorized_from)+' إلى '+referenceLabel(c.memorized_to));
  return lines.join('\n');
}
export async function previewProgressReport(ctx:Ctx,id:unknown){
  await reportActor(ctx,'progressReports.review');const r=await scopedProgress(ctx,id);
  if(r.status!=='reviewed'&&r.status!=='sent')return conflict('review required');
  return {report_id:r.id,version:r.current_version,format:(await readProgressSettings(ctx.db)).format,body:parentProgressText(r)};
}
/** Operational attendance is scoped to this subscription and Cairo month; not part of the approved content snapshot. */
export async function readProgressAttendance(ctx:Ctx,id:unknown){
  await reportActor(ctx,'progressReports.read');const r=await scopedProgress(ctx,id),start=zonedToUtc(r.month+'-01','00:00',CAIRO_TZ).toISOString(),end=zonedToUtc(nextMonth(r.month)+'-01','00:00',CAIRO_TZ).toISOString();
  const counts=await ctx.db.prepare("SELECT COALESCE(SUM(CASE WHEN status='held' THEN 1 ELSE 0 END),0) AS held,COALESCE(SUM(CASE WHEN status='student_absent' THEN 1 ELSE 0 END),0) AS student_absent,COALESCE(SUM(CASE WHEN status='teacher_absent' THEN 1 ELSE 0 END),0) AS teacher_absent,COALESCE(SUM(CASE WHEN status='held' THEN duration_min ELSE 0 END),0) AS held_minutes FROM lessons WHERE subscription_id=?1 AND family_id=?2 AND deleted_at IS NULL AND starts_at>=?3 AND starts_at<?4").bind(r.subscription_id,r.family_id,start,end).first<{held:number;student_absent:number;teacher_absent:number;held_minutes:number}>();
  if(!counts)return conflict('attendance unavailable');return {month:r.month,...counts};
}
export async function simulateProgressDelivery(env:Pick<Env,'APP_ENV'|'DB'>,ctx:Ctx,id:unknown,input:unknown,adapter:FakeProgressAdapter){
  if(env.APP_ENV!=='local'||env.DB!==ctx.db||!(adapter instanceof FakeProgressAdapter))throw new ApiError('forbidden','fake delivery is local-only');
  const actor=await reportActor(ctx,'progressReports.review',true),v=fields(input,['expected_revision','expected_version']),expected=revision(v.expected_revision),version=revision(v.expected_version),r=await scopedProgress(ctx,id,true);
  if(version!==r.current_version)return conflict('progress report version changed');
  const key='fake-progress:'+r.id+':'+version;
  if(r.status==='sent'){
    const receipt=await ctx.db.prepare("SELECT 1 FROM audit_log WHERE entity='progress_reports' AND entity_id=?1 AND action='fake_send' AND actor=?2 AND json_extract(after_json,'$.version')=?3 AND json_extract(after_json,'$.from_revision')=?4 AND json_extract(after_json,'$.dedupe_key')=?5").bind(r.id,ctx.tx.actor,version,expected,key).first();
    if(!receipt||!r.sent_to_parent_at)return conflict('report was already sent');
    return {status:'sent' as const,report_id:r.id,version,sent_to_parent_at:r.sent_to_parent_at,delivery:'fake' as const};
  }
  await guardExistingProgress(ctx,r,expected);if(r.status!=='reviewed'||!r.reviewed_by||!r.reviewed_at)return conflict('review required');
  if(!await ctx.db.prepare(CONTACTABLE).bind(r.family_id).first())return conflict('family cannot be contacted');
  ctx.tx.assert(CONTACTABLE,[r.family_id]);
  const format=(await readProgressSettings(ctx.db)).format,body=parentProgressText(r),result=adapter.accept({key,reportId:r.id,version,format,body});
  if(result==='retryable')return {status:'retryable' as const,report_id:r.id,version,delivery:'fake' as const};
  if(result!=='accepted')return conflict('fake delivery replay differs');
  const at=ctx.now.toISOString();
  ctx.tx.run("UPDATE progress_reports SET status='sent',revision=revision+1,sent_to_parent_at=?2,sent_by=?3,updated_at=?2 WHERE id=?1 AND revision=?4",[r.id,at,actor.userId,r.revision],{entity:'progress_reports',entityId:r.id,action:'fake_send',after:{version,from_revision:r.revision,revision:r.revision+1,status:'sent',sent_to_parent_at:at,sent_by:actor.userId,dedupe_key:key,delivery:'fake'}});
  ctx.tx.emit('progressReport.sent',{reportId:r.id,familyId:r.family_id});await commitProgress(ctx);
  return {status:'sent' as const,report_id:r.id,version,sent_to_parent_at:at,delivery:'fake' as const};
}

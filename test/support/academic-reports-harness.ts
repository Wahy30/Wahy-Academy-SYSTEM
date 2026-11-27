import { env } from 'cloudflare:test';
import type { Role } from '../../src/contracts/types';
import type { Permission } from '../../src/contracts/permissions';
import { authorize } from '../../src/worker/rbac';
import { ulid } from '../../src/shared/ulid';
import { resetTestimonials,rows,setting,token } from './testimonial-consents-harness';
import { fixture,progressCtx,sampleContent,REPORT_NOW,REPORT_MONTH } from './progress-reports-harness';
import { createProgressDraft,submitProgressReport,reviewProgressReport } from '../../src/modules/subscriptions/progress-reports';
export {rows,setting,token,fixture,REPORT_NOW,REPORT_MONTH};
export async function resetAcademicReports(){
  await resetTestimonials(); // test-only audit_log delete guard drop/restore already inside this isolated harness.
  await env.DB.prepare("DELETE FROM settings WHERE key='academic.cohort_min_group_size'").run();
}
export function ctx(role:Role='teacher',permission:Permission='progressReports.read',userId='u_'+role){return {db:env.DB,now:new Date(REPORT_NOW),auth:authorize({kind:'user',role,userId},permission)!};}
export async function report(f:Awaited<ReturnType<typeof fixture>>,teacherUser='u_teacher',rating=4,review=true,surah=false){
  const d=await createProgressDraft(progressCtx('progressReports.write','teacher',teacherUser),{subscription_id:f.subscriptionId,month:REPORT_MONTH,content:{...sampleContent,rating,surah_completed:surah}});
  if(review){await submitProgressReport(progressCtx('progressReports.write','teacher',teacherUser),d.id,{expected_revision:1});await reviewProgressReport(progressCtx('progressReports.review','coordinator'),d.id,{expected_revision:2});}
  return d.id;
}
export async function lesson(f:Awaited<ReturnType<typeof fixture>>,teacherId=f.teacherId,status='held',day=10,rescheduledTo:string|null=null){
  const id=ulid(),at='2026-06-'+String(day).padStart(2,'0')+'T09:00:00.000Z';
  await env.DB.prepare("INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,status,changed_by_party,rescheduled_to_id,note,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,?6,?7,?8,'Fake private lesson note',?9,?9)").bind(id,f.subscriptionId,f.familyId,teacherId,at,status,status==='cancelled'||status==='rescheduled'?'family':null,rescheduledTo,REPORT_NOW).run();return id;
}
export async function replaceSubscription(f:Awaited<ReturnType<typeof fixture>>,teacherId:string,start='2026-06-15'){
  const id=ulid();
  await env.DB.batch([env.DB.prepare("UPDATE subscriptions SET status='stopped',end_date=?2,stop_reason_key='changed',updated_at=?3 WHERE id=?1").bind(f.subscriptionId,start,REPORT_NOW),env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,replaces_subscription_id,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD',?5,'Africa/Cairo',?6,?7,?7)").bind(id,f.childId,f.familyId,teacherId,start,f.subscriptionId,REPORT_NOW)]);
  return {...f,teacherId,subscriptionId:id};
}

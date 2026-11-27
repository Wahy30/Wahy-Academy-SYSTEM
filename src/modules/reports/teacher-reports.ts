import { academicActor,fields,ref,pageParams,windowOf,forbidden,missing,type AcademicCtx } from './academic-report-policy';
import { teacherTargets,teacherAcademicPage } from '../subscriptions/academic-report-queries';
// Teacher uses no caller-selected ID. Coordinator is single-teacher academic read only; comparison is owner/admin only.
export async function readTeacherReport(ctx:AcademicCtx,input:unknown){
  const a=await academicActor(ctx,'teacher'),v=fields(input,['month','teacher_id','after','limit']),w=windowOf(v.month,ctx.now),{after,limit}=pageParams(v);
  if(a.role==='teacher'&&v.teacher_id!==undefined)return forbidden();
  const requested=a.role==='teacher'?null:ref(v.teacher_id),targets=await teacherTargets(ctx.db,a,requested,'',2);
  if(targets.length!==1)return missing();
  const result=await teacherAcademicPage(ctx.db,a,targets[0]!.id,w,after,limit);if(!result.summary)return missing();
  const students=result.students.slice(0,limit);
  return {teacher_report_month:w.month,...result.summary,students,next_cursor:result.students.length>limit?students[students.length-1]!.subscription_id:null,minutes_basis:'actual held lessons; academic reporting only' as const};
}
export async function compareTeacherReports(ctx:AcademicCtx,input:unknown){
  const a=await academicActor(ctx,'compare'),v=fields(input,['month','after','limit']),w=windowOf(v.month,ctx.now),{after,limit}=pageParams(v);
  // Bounded to ten teachers per request; no roster rows returned.
  const size=Math.min(limit,10),targets=await teacherTargets(ctx.db,a,null,after,size+1),page=targets.slice(0,size);
  const rows=[];
  for(const t of page){const r=await teacherAcademicPage(ctx.db,a,t.id,w,'',1,false);if(!r.summary)return missing();rows.push(r.summary);}
  return {teacher_report_month:w.month,rows,next_cursor:targets.length>size?page[page.length-1]!.id:null,minutes_basis:'actual held lessons; academic reporting only' as const};
}

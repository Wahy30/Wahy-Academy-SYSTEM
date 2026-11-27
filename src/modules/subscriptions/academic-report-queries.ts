// Owning-module read seam. Only explicit fields; no money, notes, contact details or writes.
import { LIVE_REPORT_FAMILY } from './progress-report-queries';
export interface AcademicWindow{month:string;today:string;from:string;to:string;now:string}
export interface TeacherTarget{id:string;user_id:string|null;name:string}
export interface AcademicAccess{userId:string;role:'teacher'|'owner'|'admin'|'coordinator'|'marketing'}
export interface TeacherTotals{teacher_report_student_count:number;teacher_report_held_count:number;teacher_report_held_minutes:number;teacher_report_student_absent_count:number;teacher_report_teacher_absent_count:number;teacher_report_pending_count:number;teacher_report_reviewed_count:number;teacher_report_sent_count:number}
export interface CurrentStudent{child_id:string;subscription_id:string;name:string;report_status:'missing'|'draft'|'submitted'|'reviewed'|'sent';report_level_key:string|null;rating:number|null;surah_completed:0|1|null;held_count:number;student_absent_count:number;teacher_absent_count:number}
const ACTOR="EXISTS(SELECT 1 FROM users u WHERE u.id=?1 AND u.role=?2 AND u.active=1 AND u.deleted_at IS NULL)";
const OWN_TEACHER=" AND t.active=1 AND t.user_id=?1 AND NOT EXISTS(SELECT 1 FROM teacher_suspensions x WHERE x.user_id=?1 AND x.lifted_at IS NULL AND x.deleted_at IS NULL)";
const TARGET='SELECT t.id,t.name,t.user_id FROM teachers t WHERE t.deleted_at IS NULL AND '+ACTOR;
export async function teacherTargets(db:D1Database,a:AcademicAccess,requested:string|null,after:string,limit:number){
  const own=a.role==='teacher';
  return (await db.prepare(TARGET+(own?OWN_TEACHER:'')+(requested===null?'':' AND t.id=?5')+' AND t.id>?3 ORDER BY t.id LIMIT ?4').bind(a.userId,a.role,after,limit,...(requested===null?[]:[requested])).all<TeacherTarget>()).results;
}
const LIVE_SUB='s.deleted_at IS NULL AND c.deleted_at IS NULL AND '+LIVE_REPORT_FAMILY;
const CURRENT_SUB=LIVE_SUB+" AND s.status='active' AND s.start_date<=?3 AND (s.end_date IS NULL OR s.end_date>?3)";
const REPORT_JOIN=" LEFT JOIN progress_reports r ON r.subscription_id=s.id AND r.child_id=s.child_id AND r.family_id=s.family_id AND r.teacher_id=s.teacher_id AND r.month=?4 AND r.deleted_at IS NULL LEFT JOIN progress_report_versions v ON v.report_id=r.id AND v.version=r.current_version AND v.family_id=r.family_id AND v.subscription_id=r.subscription_id AND v.month=r.month AND v.deleted_at IS NULL";
const REVIEWED="r.status IN ('reviewed','sent') AND r.reviewed_at IS NOT NULL AND r.reviewed_by IS NOT NULL AND r.reviewed_at<=?7 AND v.id IS NOT NULL";
const DONE="l.deleted_at IS NULL AND l.starts_at>=?5 AND l.starts_at<?6 AND l.starts_at<=?7";
function teacherCtes(a:AcademicAccess){
  return 'WITH target AS ('+TARGET+(a.role==='teacher'?OWN_TEACHER:'')+' AND t.id=?8), roster AS (SELECT s.id AS subscription_id,s.child_id,c.name,COALESCE(r.status,\'missing\') AS report_status,CASE WHEN '+REVIEWED+' THEN v.report_level_key END AS report_level_key,CASE WHEN '+REVIEWED+' THEN v.rating END AS rating,CASE WHEN '+REVIEWED+' THEN v.surah_completed END AS surah_completed FROM subscriptions s JOIN target t ON t.id=s.teacher_id JOIN families f ON f.id=s.family_id JOIN children c ON c.id=s.child_id AND c.family_id=s.family_id'+REPORT_JOIN+' WHERE '+CURRENT_SUB+'), actual AS (SELECT l.subscription_id,l.status,l.duration_min FROM lessons l JOIN target t ON t.id=l.teacher_id JOIN subscriptions s ON s.id=l.subscription_id AND s.family_id=l.family_id JOIN children c ON c.id=s.child_id AND c.family_id=s.family_id JOIN families f ON f.id=s.family_id WHERE '+LIVE_SUB+' AND '+DONE+" AND (l.status='held' OR (l.status IN ('student_absent','teacher_absent') AND EXISTS(SELECT 1 FROM roster rr WHERE rr.subscription_id=s.id))))";
}
export async function teacherAcademicPage(db:D1Database,a:AcademicAccess,teacherId:string,w:AcademicWindow,after:string,limit:number,includeStudents=true){
  const cte=teacherCtes(a),args=[a.userId,a.role,w.today,w.month,w.from,w.to,w.now,teacherId];
  // Both reads in one D1 batch; the target and live roster are revalidated inside each statement.
  const totals=cte+" SELECT t.id AS teacher_id,t.name AS teacher_name,(SELECT COUNT(DISTINCT child_id) FROM roster) AS teacher_report_student_count,(SELECT COUNT(*) FROM actual WHERE status='held') AS teacher_report_held_count,(SELECT COALESCE(SUM(duration_min),0) FROM actual WHERE status='held') AS teacher_report_held_minutes,(SELECT COUNT(*) FROM actual WHERE status='student_absent') AS teacher_report_student_absent_count,(SELECT COUNT(*) FROM actual WHERE status='teacher_absent') AS teacher_report_teacher_absent_count,(SELECT COUNT(*) FROM roster WHERE report_status IN ('missing','draft','submitted')) AS teacher_report_pending_count,(SELECT COUNT(*) FROM roster WHERE report_status IN ('reviewed','sent')) AS teacher_report_reviewed_count,(SELECT COUNT(*) FROM roster WHERE report_status='sent') AS teacher_report_sent_count FROM target t";
  const page=cte+" SELECT r.*,(SELECT COUNT(*) FROM actual a WHERE a.subscription_id=r.subscription_id AND a.status='held') AS held_count,(SELECT COUNT(*) FROM actual a WHERE a.subscription_id=r.subscription_id AND a.status='student_absent') AS student_absent_count,(SELECT COUNT(*) FROM actual a WHERE a.subscription_id=r.subscription_id AND a.status='teacher_absent') AS teacher_absent_count FROM roster r WHERE r.subscription_id>?9 ORDER BY r.subscription_id LIMIT ?10";
  const [summary,students]=await db.batch([db.prepare(totals).bind(...args),...(includeStudents?[db.prepare(page).bind(...args,after,limit+1)]:[])]);
  return {summary:((summary?.results??[]) as unknown as (TeacherTotals&{teacher_id:string;teacher_name:string})[])[0]??null,students:(students?.results??[]) as unknown as CurrentStudent[]};
}

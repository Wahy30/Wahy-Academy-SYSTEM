import type { CohortSupport } from '../subscriptions/academic-report-queries';
const enough=(children:number,families:number,k:number)=>Number.isSafeInteger(children)&&Number.isSafeInteger(families)&&children>=k&&families>=k;
const percent=(x:number)=>Math.round(x*1000)/10;
// Explicit fixed projection. No support counts, grand totals, margins, arbitrary drill-down, or raw IDs.
export function releaseCohort(r:CohortSupport,k:number,observation:string){
  const group=enough(r.students,r.families,k),review=group&&enough(r.reviewed_children,r.reviewed_families,k)&&enough(r.unreviewed_children,r.unreviewed_families,k);
  const rating=group&&enough(r.rating_children,r.rating_families,k)&&r.rating_mean!==null&&Number.isFinite(r.rating_mean);
  const attendance=group&&enough(r.attendance_children,r.attendance_families,k)&&enough(r.held_children,r.held_families,k)&&enough(r.absent_children,r.absent_families,k)&&r.attendance_mean!==null&&Number.isFinite(r.attendance_mean);
  const surah=group&&enough(r.surah_children,r.surah_families,k)&&enough(r.completed_children,r.completed_families,k)&&enough(r.incomplete_children,r.incomplete_families,k)&&r.surah_mean!==null&&Number.isFinite(r.surah_mean);
  return {cohort_enrollment_month:r.month_start.slice(0,7),cohort_observation_month:observation,
    cohort_student_count:group?r.students:null,cohort_family_count:group?r.families:null,
    cohort_reviewed_count:review?r.reviewed_children:null,cohort_report_coverage:review?percent(r.reviewed_children/r.students):null,
    cohort_attendance_rate:attendance?percent(r.attendance_mean!):null,cohort_rating_mean:rating?Math.round(r.rating_mean!*10)/10:null,
    cohort_surah_completion_rate:surah?percent(r.surah_mean!):null,cohort_suppressed:!(group&&review&&rating&&attendance&&surah)};
}

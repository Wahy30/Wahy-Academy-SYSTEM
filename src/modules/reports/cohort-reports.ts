import { ApiError } from '../../contracts/api';
import { academicActor,fields,windowOf,forbidden,type AcademicCtx } from './academic-report-policy';
import { cohortSupport } from '../subscriptions/academic-report-queries';
import { COHORT_MIN_GROUP_SIZE,COHORT_DEFAULT_MIN,COHORT_MAX_MIN } from './academic-report-settings';
import { releaseCohort } from './cohort-policy';
export async function readCohortReport(ctx:AcademicCtx,input:unknown){
  const a=await academicActor(ctx,'cohort'),v=fields(input,['month']),w=windowOf(v.month,ctx.now);
  // Setting and support counts read in one SQL snapshot, including every empty fixed month.
  const raw=await cohortSupport(ctx.db,a,w,COHORT_MIN_GROUP_SIZE,COHORT_DEFAULT_MIN,COHORT_MAX_MIN);
  if(raw.length!==12)return forbidden();
  const k=raw[0]!.minimum;
  if(k===null||!Number.isSafeInteger(k)||k<COHORT_DEFAULT_MIN||k>COHORT_MAX_MIN||raw.some(r=>r.minimum!==k))throw new ApiError('conflict','cohort privacy setting unavailable');
  return {cohort_observation_month:w.month,min_group_size:k,rows:raw.map(r=>releaseCohort(r,k,w.month)),release_mode:'fixed_cells_no_totals' as const};
}

import { TRIAL_REBOOK_PENDING_FILTER_SQL } from '../trials/queries';
import { recoveryConflict,recoveryInstant,type RecoveryProjection,type RecoveryRow } from './trial-recovery-policy';
import type { RecoveryFixture } from './trial-recovery-fixtures';
// SELECT-only; trials is a CTE shadowing the persisted table. No actual family/trial rows.
export async function projectRecovery(db:D1Database,f:RecoveryFixture):Promise<RecoveryProjection>{
 recoveryInstant(f.from);recoveryInstant(f.asOf);if(f.families.length>1000||f.trials.length>2000)return recoveryConflict();
 const sql=`WITH trials AS (
 SELECT json_extract(value,'$.id') id,json_extract(value,'$.family_id') family_id,json_extract(value,'$.child_id') child_id,
 json_extract(value,'$.starts_at') starts_at,json_extract(value,'$.created_at') created_at,json_extract(value,'$.status') status,
 json_extract(value,'$.rescheduled_from_id') rescheduled_from_id,json_extract(value,'$.deleted_at') deleted_at FROM json_each(?)
 ) SELECT *,CASE WHEN ${TRIAL_REBOOK_PENDING_FILTER_SQL} THEN 1 ELSE 0 END rebook_pending FROM trials`;
 const {results}=await db.prepare(sql).bind(JSON.stringify(f.trials)).all<RecoveryRow>();
 if(results.length!==f.trials.length)return recoveryConflict();return {from:f.from,asOf:f.asOf,families:f.families,trials:results};
}

import { STAGE_KEYS,type StageKey } from '../../contracts/types';
import { LOST_FAMILY_FILTER_SQL,NEXT_STEP_OVERDUE_SQL } from '../families/queries';
import { CURRENT_STAGE_OWN_SQL,CURRENT_STAGE_TIP_SQL } from '../pipeline/queries';
import { INITIAL_STAGE } from '../pipeline/keys';
import { BACKLOG_STAGES,backlogConflict,backlogInstant,type BacklogRow } from './followup-backlog-policy';
import type { BacklogFixture } from './followup-backlog-fixtures';
// All family/stage rows are bound fictional JSON. stage_history is a CTE, not a stored table.
// Reuse the exact pipeline tip predicate and listLost eligibility/strict due predicate.
export async function projectBacklog(db:D1Database,f:BacklogFixture):Promise<BacklogRow[]>{
 backlogInstant(f.asOf);if(f.families.length>1000||f.history.length>2000)return backlogConflict();
 const sql=`WITH family_facts AS (
 SELECT DISTINCT json_extract(value,'$.id') id,json_extract(value,'$.next_step_at') next_step_at,json_extract(value,'$.deleted_at') deleted_at,json_extract(value,'$.anonymized_at') anonymized_at,json_extract(value,'$.merged_into_id') merged_into_id,json_extract(value,'$.contact_opt_out') contact_opt_out FROM json_each(?)
 ), stage_history AS (
 SELECT DISTINCT json_extract(value,'$.id') id,json_extract(value,'$.family_id') family_id,json_extract(value,'$.to_stage_key') to_stage_key,json_extract(value,'$.prev_id') prev_id,json_extract(value,'$.merged_from_family_id') merged_from_family_id,json_extract(value,'$.deleted_at') deleted_at FROM json_each(?)
 ), tips AS (
 SELECT family_id,MIN(to_stage_key) stage_key,COUNT(*) n FROM stage_history WHERE ${CURRENT_STAGE_TIP_SQL} GROUP BY family_id
 ), projected AS (
 SELECT f.*,COALESCE(t.stage_key,'${INITIAL_STAGE}') stage_key FROM family_facts f LEFT JOIN tips t ON t.family_id=f.id
 ), issues AS (
 SELECT 1 FROM family_facts GROUP BY id HAVING COUNT(*)<>1
 UNION ALL SELECT 1 FROM stage_history GROUP BY id HAVING COUNT(*)<>1
 UNION ALL SELECT 1 FROM tips WHERE n<>1
 UNION ALL SELECT 1 FROM stage_history WHERE ${CURRENT_STAGE_OWN_SQL} AND NOT EXISTS(SELECT 1 FROM tips WHERE tips.family_id=stage_history.family_id)
 UNION ALL SELECT 1 FROM projected WHERE stage_key NOT IN (${STAGE_KEYS.map(k=>"'"+k+"'").join(',')})
 )
 SELECT id,stage_key,next_step_at,0 invalid FROM projected WHERE ${LOST_FAMILY_FILTER_SQL} AND merged_into_id IS NULL AND ${NEXT_STEP_OVERDUE_SQL} AND stage_key IN (${BACKLOG_STAGES.map(k=>"'"+k+"'").join(',')})
 UNION ALL SELECT '',NULL,NULL,1 WHERE EXISTS(SELECT 1 FROM issues)`;
 const {results}=await db.prepare(sql).bind(JSON.stringify(f.families),JSON.stringify(f.history),f.asOf).all<{id:string;stage_key:StageKey;next_step_at:string;invalid:number}>();
 if(results.some(r=>r.invalid)||results.length>1000)return backlogConflict();return results.map(({id,stage_key,next_step_at})=>({id,stage_key,next_step_at}));
}

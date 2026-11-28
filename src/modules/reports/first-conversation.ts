// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Operational cohort, not the first-payment acquisition KPI. Only creation dates select members;
// later recorded stage entries count even beyond the selected creation window.
import type { StageKey } from '../../contracts/types';
import { FINAL_CONVERSION_STAGES, INITIAL_STAGE, MERGE_ACTOR } from '../pipeline/keys';
import type { FunnelCounts } from '../pipeline/queries';
import { FAMILY_ROOTS_CTE } from './acquisition';

// The earliest created_at across a merged lineage defines its single Cairo cohort.
// Map history to current roots even before the asynchronous history transfer; no synthetic merge entries.
const COHORT_SQL=FAMILY_ROOTS_CTE+`,
  cohort AS (
    SELECT r.family_id FROM family_roots r JOIN families f ON f.id=r.id
    GROUP BY r.family_id HAVING MIN(f.created_at)>=?1 AND MIN(f.created_at)<?2
  ), reached AS (
    SELECT DISTINCT c.family_id,h.to_stage_key AS stage FROM cohort c
    JOIN family_roots r ON r.family_id=c.family_id JOIN stage_history h ON h.family_id=r.id
    WHERE h.deleted_at IS NULL AND h.actor<>?3
  )
  SELECT ?4 AS stage,COUNT(*) AS n FROM cohort
  UNION ALL SELECT stage,COUNT(*) FROM reached WHERE stage<>?4 GROUP BY stage
  UNION ALL SELECT 'converted',COUNT(DISTINCT family_id) FROM reached WHERE stage IN (SELECT value FROM json_each(?5))`;
export async function firstConversationCounts(db:D1Database,fromIso:string,toIso:string):Promise<FunnelCounts>{
  const rows=(await db.prepare(COHORT_SQL).bind(fromIso,toIso,MERGE_ACTOR,INITIAL_STAGE,JSON.stringify(FINAL_CONVERSION_STAGES)).all<{stage:StageKey|'converted';n:number}>()).results;
  const result:FunnelCounts={entered:{},converted:0};
  for(const r of rows){
    if(r.stage==='converted')result.converted=r.n;
    else if(r.n>0)result.entered[r.stage]=r.n;
  }
  return result;
}

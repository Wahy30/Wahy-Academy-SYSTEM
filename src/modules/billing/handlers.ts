// Partial Task 9 — Billing Slice 1 (A), UNREVIEWED.
import type { EventHandler } from '../../contracts/module';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, mergePath } from '../families/queries';
export const onFamilyMerged:EventHandler<'family.merged'>=async(event,{env,tx,now})=>{
  const source=event.payload.sourceFamilyId,path=await mergePath(env.DB,source),final=path[path.length-1]!;
  if(final===source)return;
  // Include earlier merged descendants if their own handler is still pending. Only ownership references move.
  const sql=FAMILY_AND_MERGED_SQL,at=now.toISOString();
  for(const table of ['invoices','payments','payment_requests'] as const){
    const r=await env.DB.prepare('SELECT 1 FROM '+table+' WHERE family_id IN '+sql+' LIMIT 1').bind(source).first();
    if(!r)continue;
    tx.assert(CANONICAL_FAMILY_SQL,[final]);
    tx.run('UPDATE '+table+' SET family_id=?2,updated_at=?3 WHERE family_id IN '+sql,[source,final,at],
      {entity:table,entityId:final,action:'merge',after:{source_family_id:source}});
  }
};
// No free text/raw provider references/card data in this slice. Keep amounts, dates, opaque hashes and FK links.
// Anonymization blocks new payments via service/DB guards. No write necessary on historical financial rows.
export const onFamilyAnonymized:EventHandler<'family.anonymized'>=async()=>{};

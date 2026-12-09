import type { HandlerCtx, PeriodicHook } from '../../contracts/module';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, isAnonymized, mergePath } from '../families/queries';
import { cleanupRows, CLEAR_FIELDS } from '../imports/common';
const TABLE='import_subscription_rows', clear=CLEAR_FIELDS[TABLE].map(k=>k+'=NULL').join(',');
export const subscriptionImportCleanup:PeriodicHook=ctx=>cleanupRows(ctx,TABLE);
// No personal text in these rows; still clear temporary booking/money before an erased row can run.
export async function eraseSubscriptionImports({env,tx,now}:HandlerCtx,familyId:string){
  const where='family_id IN '+FAMILY_AND_MERGED_SQL+" AND status='pending'";
  if(!await env.DB.prepare('SELECT 1 FROM '+TABLE+' WHERE '+where+' LIMIT 1').bind(familyId).first())return;
  tx.run('UPDATE '+TABLE+" SET status='erased',reason_key='family_erased',updated_at=?2,"+clear+' WHERE '+where,[familyId,now.toISOString()],{entity:TABLE,entityId:familyId,action:'erase_import_rows'});
}
export async function mergeSubscriptionImports(ctx:HandlerCtx,source:string){
  const {env,tx,now}=ctx;
  if(!await env.DB.prepare('SELECT 1 FROM '+TABLE+' WHERE family_id=?1 LIMIT 1').bind(source).first())return;
  const path=await mergePath(env.DB,source),target=path[path.length-1]!;
  if(target===source)return;
  tx.assert(CANONICAL_FAMILY_SQL,[target], 'family_changed');
  const erased=await isAnonymized(env.DB,target);
  if(erased){
    await eraseSubscriptionImports(ctx,target);
  }else tx.assert(CANONICAL_FAMILY_SQL+' AND anonymized_at IS NULL',[target], 'family_changed');
  tx.run('UPDATE '+TABLE+' SET family_id=?2,updated_at=?3 WHERE family_id=?1',[source,target,now.toISOString()],{entity:TABLE,entityId:target,action:'merge_import_refs',after:{source_family_id:source}});
}

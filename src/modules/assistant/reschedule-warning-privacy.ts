// Mandatory privacy lifecycle only; no lesson handlers, task creation or hooks.
import type { EventHandler,HandlerTx } from '../../contracts/module';
import { canonicalFamilyId,CANONICAL_FAMILY_SQL,FAMILY_AND_MERGED_SQL } from '../families/queries';
import { redactAudit } from '../../worker/audit-redaction';
const W='family_reschedule_warnings',S='reschedule_warning_status',where='family_id IN '+FAMILY_AND_MERGED_SQL;
const clear="reschedule_warning_threshold=NULL,reschedule_warning_window_days=NULL,reschedule_warning_as_of=NULL,"+S+"='erased'";
async function erase(db:D1Database,tx:HandlerTx,at:Date,id:string){
 const dirty=where+" AND "+S+"<>'erased'";
 let cursor='',found=false;
 for(;;){
  const rows=(await db.prepare('SELECT id FROM '+W+' WHERE '+dirty+' AND id>?2 ORDER BY id LIMIT 100').bind(id,cursor).all<{id:string}>()).results;
  if(!rows.length)break;found=true;
  await redactAudit(db,{targets:rows.map(r=>({entity:W,entityId:r.id})),reason:'family anonymized',actor:tx.actor,userId:null,now:at});cursor=rows[rows.length-1]!.id;
  if(rows.length<100)break;
 }
 if(!found)return;
 tx.assert('SELECT 1 FROM families WHERE id=?1 AND anonymized_at IS NOT NULL',[id]);
 tx.run('UPDATE '+W+' SET '+clear+',updated_at=MAX(updated_at,?2) WHERE '+dirty,[id,at.toISOString()],{entity:W,entityId:id,action:'anonymize',after:{status:'erased'}});
}
export const onWarningFamilyAnonymized:EventHandler<'family.anonymized'>=async(e,{env,tx,now})=>{await erase(env.DB,tx,now,e.payload.familyId);};
export const onWarningFamilyMerged:EventHandler<'family.merged'>=async(e,{env,tx,now})=>{
 const db=env.DB,id=await canonicalFamilyId(db,e.payload.sourceFamilyId);
 if(id===e.payload.sourceFamilyId)return;
 const f=await db.prepare('SELECT anonymized_at,contact_opt_out FROM families WHERE id=?1 AND deleted_at IS NULL AND merged_into_id IS NULL').bind(id).first<{anonymized_at:string|null;contact_opt_out:number}>();
 if(!f)throw Error('warning merge target changed; retry');
 const count=await db.prepare('SELECT 1 FROM '+W+' WHERE '+where+' AND family_id<>?1 LIMIT 1').bind(id).first();
 if(!count)return;
 tx.assert(CANONICAL_FAMILY_SQL,[id]);tx.assert('SELECT 1 FROM families WHERE id=?1 AND anonymized_at IS ?2 AND contact_opt_out=?3',[id,f.anonymized_at,f.contact_opt_out]);
 tx.assert('SELECT 1 WHERE ?2 IN '+FAMILY_AND_MERGED_SQL,[id,e.payload.sourceFamilyId]);
 const at=now.toISOString();
 if(f.anonymized_at)await erase(db,tx,now,id);
 else if(f.contact_opt_out)tx.run('UPDATE '+W+" SET "+S+"='cancelled',updated_at=MAX(updated_at,?2) WHERE "+where+" AND "+S+"='pending'",[id,at],{entity:W,entityId:id,action:'merge_cancel',after:{status:'cancelled'}});
 else tx.run('UPDATE '+W+" SET "+S+"='superseded',updated_at=MAX(updated_at,?2) WHERE "+where+" AND "+S+"='pending' AND id<>(SELECT id FROM "+W+" WHERE "+where+" AND "+S+"='pending' ORDER BY created_at,id LIMIT 1)",[id,at],{entity:W,entityId:id,action:'merge_supersede',after:{status:'superseded'}});
 tx.run('UPDATE '+W+' SET family_id=?1,updated_at=MAX(updated_at,?2) WHERE '+where+' AND family_id<>?1',[id,at],{entity:W,entityId:id,action:'merge',after:{canonical:true}});
};

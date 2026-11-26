// Partial Task 9 — Billing Slice 1 (A), UNREVIEWED.
import type { EventHandler } from '../../contracts/module';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, mergePath } from '../families/queries';
import { redactAudit } from '../../worker/audit-redaction';

const noteTargets=async(db:D1Database,familyId:string)=>(await db.prepare('SELECT id FROM payment_requests WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND reason_note IS NOT NULL').bind(familyId).all<{id:string}>()).results.map(r=>({entity:'payment_requests',entityId:r.id}));
export const onFamilyMerged:EventHandler<'family.merged'>=async(event,{env,tx,now})=>{
  const source=event.payload.sourceFamilyId,path=await mergePath(env.DB,source),final=path[path.length-1]!;
  if(final===source)return;
  // Include earlier merged descendants if their own handler is still pending. Only ownership references move.
  const sql=FAMILY_AND_MERGED_SQL,at=now.toISOString();
  for(const table of ['invoices','payments','payment_requests','invoice_drafts'] as const){
    const r=await env.DB.prepare('SELECT 1 FROM '+table+' WHERE family_id IN '+sql+' LIMIT 1').bind(source).first();
    if(!r)continue;
    tx.assert(CANONICAL_FAMILY_SQL,[final]);
    let clear='';
    if(table==='payment_requests'){
      const target=await env.DB.prepare('SELECT anonymized_at FROM families WHERE id=?1').bind(final).first<{anonymized_at:string|null}>();
      // A late erasure changes this snapshot; retry instead of moving free text to a closed family.
      tx.assert('SELECT 1 FROM families WHERE id=?1 AND anonymized_at IS ?2',[final,target!.anonymized_at]);
      if(target!.anonymized_at!==null){
        const targets=await noteTargets(env.DB,source);
        if(targets.length)await redactAudit(env.DB,{targets,fields:['reason_note'],reason:'erasure_request',actor:tx.actor,userId:null,now});
        clear=',reason_note=NULL';
      }
    }
    tx.run('UPDATE '+table+' SET family_id=?2,updated_at=?3'+clear+' WHERE family_id IN '+sql,[source,final,at],
      {entity:table,entityId:final,action:'merge',after:{source_family_id:source}});
  }
};
// Only free text is erased; financial facts and decision timestamps remain intact.
export const onFamilyAnonymized:EventHandler<'family.anonymized'>=async(event,{env,tx,now})=>{
  const familyId=event.payload.familyId,targets=await noteTargets(env.DB,familyId);
  if(!targets.length)return;
  await redactAudit(env.DB,{targets,fields:['reason_note'],reason:'erasure_request',actor:tx.actor,userId:null,now});
  tx.run('UPDATE payment_requests SET reason_note=NULL WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND reason_note IS NOT NULL',[familyId],
    {entity:'payment_requests',entityId:familyId,action:'anonymize',after:{cleared:['reason_note']}});
};

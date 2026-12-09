// Partial Task 9 — Billing Slice 1 (A), UNREVIEWED.
import type { EventHandler,HandlerTx } from '../../contracts/module';
import { conflict } from './validation';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, mergePath } from '../families/queries';
import { redactAudit } from '../../worker/audit-redaction';

// Keep target reads and redaction target sets small. The runtime still owns the source-row commit.
const NOTE_SCOPE=' FROM payment_requests WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND reason_note IS NOT NULL AND (?2 IS NULL OR id>?2)';
async function redactNotes(db:D1Database,tx:HandlerTx,now:Date,familyId:string){
  let cursor:string|null=null,found=false;
  for(;;){
    const page:{id:string}[]=(await db.prepare('SELECT id'+NOTE_SCOPE+' ORDER BY id LIMIT 100').bind(familyId,cursor).all<{id:string}>()).results;
    if(!page.length){tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1'+NOTE_SCOPE+')',[familyId,cursor], 'record_changed');return found;}
    const last:string=page[page.length-1]!.id,ids:string[]=page.map((r:{id:string})=>r.id);
    await redactAudit(db,{targets:ids.map((entityId:string)=>({entity:'payment_requests',entityId})),fields:['reason_note'],reason:'erasure_request',actor:tx.actor,userId:null,now});
    // A late merged descendant may introduce notes even behind the cursor. Fail the source write
    // rather than clear a note whose audit was not redacted; retry from the beginning.
    tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1'+NOTE_SCOPE+' AND id<=?3 AND id NOT IN (SELECT value FROM json_each(?4)))',[familyId,cursor,last,JSON.stringify(ids)], 'record_changed');
    found=true;cursor=last;
  }
}
export const onFamilyMerged:EventHandler<'family.merged'>=async(event,{env,tx,now})=>{
  const source=event.payload.sourceFamilyId,path=await mergePath(env.DB,source),final=path[path.length-1]!;
  if(final===source)return;
  // Include earlier merged descendants if their own handler is still pending. Only ownership references move.
  const sql=FAMILY_AND_MERGED_SQL,at=now.toISOString();
  // الأسرة الهدف ممكن تتنضف بين الدمج واشتغال الـhandler (الدمج نفسه بيرفض هدف متمسح — families/service.ts:848)،
  // فده مسار تنضيف مش كتابة عمل: بنقارن الحالة باللقطة بدل ما نطلب أسرة حيّة، واللي بيتغير في اللقطة يفشل ويتعاد.
  const tgt=await env.DB.prepare('SELECT anonymized_at,deleted_at FROM families WHERE id=?1').bind(final)
    .first<{anonymized_at:string|null;deleted_at:string|null}>();
  const erased=tgt!.anonymized_at!==null;
  for(const table of ['invoices','payments','payment_requests','invoice_drafts'] as const){
    const r=await env.DB.prepare('SELECT 1 FROM '+table+' WHERE family_id IN '+sql+' LIMIT 1').bind(source).first();
    if(!r)continue;
    tx.assert(CANONICAL_FAMILY_SQL,[final], 'family_merged');
    // A late erasure changes this snapshot; retry instead of moving free text to a closed family.
    tx.assert('SELECT 1 FROM families WHERE id=?1 AND anonymized_at IS ?2 AND deleted_at IS ?3',[final,tgt!.anonymized_at,tgt!.deleted_at], 'family_anonymized');
    let clear='';
    if(erased&&table==='payment_requests'){
      await redactNotes(env.DB,tx,now,source);
      clear=',reason_note=NULL';
    }
    tx.run('UPDATE '+table+' SET family_id=?2,updated_at=?3'+clear+' WHERE family_id IN '+sql,[source,final,at],
      {entity:table,entityId:final,action:'merge',after:{source_family_id:source,guard:erased?'cleanup':'live',target_anonymized_at:tgt!.anonymized_at}});
  }
};
// Only free text is erased; financial facts and decision timestamps remain intact.
export const onFamilyAnonymized:EventHandler<'family.anonymized'>=async(event,{env,tx,now})=>{
  const familyId=event.payload.familyId,erased='SELECT 1 FROM families WHERE id=?1 AND anonymized_at IS NOT NULL';
  if(!await env.DB.prepare(erased).bind(familyId).first())return conflict('family erasure unavailable');
  tx.assert(erased,[familyId], 'family_anonymized');
  if(!await redactNotes(env.DB,tx,now,familyId))return;
  tx.run('UPDATE payment_requests SET reason_note=NULL WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND reason_note IS NOT NULL',[familyId],
    {entity:'payment_requests',entityId:familyId,action:'anonymize',after:{cleared:['reason_note']}});
};

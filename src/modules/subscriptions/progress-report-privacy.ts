import type { HandlerTx } from '../../contracts/module';
import { CANONICAL_FAMILY_SQL,FAMILY_AND_MERGED_SQL,canonicalFamilyId,getFamily } from '../families/queries';
import { redactAudit } from '../../worker/audit-redaction';

const PRIVATE_COLUMNS=['memorized_from','memorized_to','report_level_key','rating','surah_completed','teacher_notes'] as const;
const clear=PRIVATE_COLUMNS.map(k=>k+'=NULL').join(',');
const dirty=PRIVATE_COLUMNS.map(k=>k+' IS NOT NULL').join(' OR ');
export async function eraseProgressReports(db:D1Database,tx:HandlerTx,now:Date,familyId:string):Promise<void>{
  const found=(await db.prepare('SELECT id FROM progress_report_versions WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND ('+dirty+')').bind(familyId).all<{id:string}>()).results;
  if(!found.length)return;
  tx.assert('SELECT 1 FROM families WHERE id=?1 AND anonymized_at IS NOT NULL',[familyId]);
  await redactAudit(db,{targets:found.map(r=>({entity:'progress_report_versions',entityId:r.id})),reason:'family anonymized',actor:tx.actor,userId:null,now});
  tx.run('UPDATE progress_report_versions SET '+clear+',updated_at=?2 WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND ('+dirty+')',[familyId,now.toISOString()],{entity:'progress_report_versions',entityId:familyId,action:'anonymize',after:{cleared:PRIVATE_COLUMNS}});
}
export async function mergeProgressReports(db:D1Database,tx:HandlerTx,now:Date,source:string):Promise<void>{
  const versions=(await db.prepare('SELECT id FROM progress_report_versions WHERE family_id=?1').bind(source).all<{id:string}>()).results;
  const count=(await db.prepare('SELECT COUNT(*) AS n FROM progress_reports WHERE family_id=?1').bind(source).first<{n:number}>())!.n;
  if(!versions.length&&!count)return;
  const final=await canonicalFamilyId(db,source);if(final===source)return;
  const f=await getFamily(db,final);if(!f)throw Error('progress report family changed; retry');
  tx.assert(CANONICAL_FAMILY_SQL,[final]);tx.assert('SELECT 1 FROM families WHERE id=?1 AND anonymized_at IS ?2',[final,f.anonymized_at]);
  tx.assert('SELECT 1 WHERE (SELECT COUNT(*) FROM progress_report_versions WHERE family_id=?1)=?2 AND (SELECT COUNT(*) FROM progress_reports WHERE family_id=?1)=?3',[source,versions.length,count]);
  if(f.anonymized_at&&versions.length)await redactAudit(db,{targets:versions.map(r=>({entity:'progress_report_versions',entityId:r.id})),reason:'family anonymized',actor:tx.actor,userId:null,now});
  const at=now.toISOString();
  if(versions.length)tx.run('UPDATE progress_report_versions SET family_id=?2,updated_at=?3'+(f.anonymized_at?','+clear:'')+' WHERE family_id=?1',[source,final,at],{entity:'progress_report_versions',entityId:final,action:'merge',after:{source_family_id:source,rows:versions.length}});
  if(count)tx.run('UPDATE progress_reports SET family_id=?2,revision=revision+1,updated_at=?3 WHERE family_id=?1',[source,final,at],{entity:'progress_reports',entityId:final,action:'merge',after:{source_family_id:source,rows:count}});
}

// Same families-owned transaction as merge/erasure; no delayed privacy window.
import type { HandlerTx } from '../../contracts/module';
import { FAMILY_AND_MERGED_SQL } from './queries';
import { PERSONAL } from '../imports/common';
export const PHONE_COLUMNS = ['phone_e164','phone2_e164','phone3_e164','phone4_e164','phone5_e164'] as const;
export function mergeImportRows(tx:HandlerTx, source:string, target:string, at:string) {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  tx.run('UPDATE old_chats SET family_id=?2,updated_at=?3 WHERE family_id=?1',[source,target,at],{entity:'old_chats',entityId:target,action:'merge_import_refs',after:{source_family_id:source}});
  for (const table of ['import_family_rows','import_child_rows'] as const) {
    tx.run('UPDATE '+table+' SET family_id=?2,updated_at=?3 WHERE family_id=?1',[source,target,at],{entity:table,entityId:target,action:'merge_import_refs',after:{source_family_id:source}});
  }
}
export function eraseImportRows(tx:HandlerTx, familyId:string, at:string) {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  tx.run("UPDATE old_chats SET status='erased',reason_key='family_erased',raw_text=NULL,parent_name=NULL,phone_e164=NULL,updated_at=?2 WHERE family_id IN "+FAMILY_AND_MERGED_SQL+" OR phone_e164 IN (SELECT phone_e164 FROM family_contacts WHERE family_id IN "+FAMILY_AND_MERGED_SQL+" AND phone_e164 IS NOT NULL)",[familyId,at],{entity:'old_chats',entityId:familyId,action:'erase_import_rows',after:{status:'erased',reason_key:'family_erased',cleared:['raw_text','parent_name','phone_e164']}});
  const phoneMatch = PHONE_COLUMNS.map(c=>c+' IN (SELECT phone_e164 FROM family_contacts WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND phone_e164 IS NOT NULL)').join(' OR ');
  for (const table of ['import_family_rows','import_child_rows'] as const) {
    const where = 'family_id IN '+FAMILY_AND_MERGED_SQL+(table==='import_family_rows'?' OR '+phoneMatch:'');
    tx.run('UPDATE '+table+" SET status='erased',reason_key='family_erased',updated_at=?2,"+PERSONAL[table].map(k=>k+'=NULL').join(',')+' WHERE '+where,[familyId,at],{entity:table,entityId:familyId,action:'erase_import_rows',after:{status:'erased',reason_key:'family_erased',cleared:PERSONAL[table]}});
  }
}
/** Do not let a queued old phone recreate a card after the contact has been removed. */
export function invalidateRemovedPhone(tx:HandlerTx, contactId:string, at:string) {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  tx.run("UPDATE old_chats SET status='failed',reason_key='contact_removed',raw_text=NULL,parent_name=NULL,phone_e164=NULL,updated_at=?2 WHERE status IN ('pending','classified') AND phone_e164=(SELECT phone_e164 FROM family_contacts WHERE id=?1)",[contactId,at],{entity:'old_chats',entityId:contactId,action:'invalidate_removed_contact',after:{status:'failed',reason_key:'contact_removed',cleared:['raw_text','parent_name','phone_e164']}});
  const matches=PHONE_COLUMNS.map(c=>c+'=(SELECT phone_e164 FROM family_contacts WHERE id=?1)').join(' OR ');
  tx.run("UPDATE import_family_rows SET status='failed',reason_key='contact_removed',updated_at=?2,"+PERSONAL.import_family_rows.map(k=>k+'=NULL').join(',')+" WHERE status='pending' AND ("+matches+')',
    [contactId,at],{entity:'import_family_rows',entityId:contactId,action:'invalidate_removed_contact',after:{status:'failed',reason_key:'contact_removed',cleared:PERSONAL.import_family_rows}});
}

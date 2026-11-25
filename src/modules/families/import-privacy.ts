// Same families-owned transaction as merge/erasure; no delayed privacy window.
import type { HandlerTx } from '../../contracts/module';
import { FAMILY_AND_MERGED_SQL } from './queries';
import { PERSONAL } from '../imports/common';
export const PHONE_COLUMNS = ['phone_e164','phone2_e164','phone3_e164','phone4_e164','phone5_e164'] as const;
export function mergeImportRows(tx:HandlerTx, source:string, target:string, at:string) {
  for (const table of ['import_family_rows','import_child_rows'] as const) {
    tx.run('UPDATE '+table+' SET family_id=?2,updated_at=?3 WHERE family_id=?1',[source,target,at],{entity:table,entityId:target,action:'merge_import_refs',after:{source_family_id:source}});
  }
}
export function eraseImportRows(tx:HandlerTx, familyId:string, at:string) {
  const phoneMatch = PHONE_COLUMNS.map(c=>c+' IN (SELECT phone_e164 FROM family_contacts WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND phone_e164 IS NOT NULL)').join(' OR ');
  for (const table of ['import_family_rows','import_child_rows'] as const) {
    const where = 'family_id IN '+FAMILY_AND_MERGED_SQL+(table==='import_family_rows'?' OR '+phoneMatch:'');
    tx.run('UPDATE '+table+" SET status='erased',reason_key='family_erased',updated_at=?2,"+PERSONAL[table].map(k=>k+'=NULL').join(',')+' WHERE '+where,[familyId,at],{entity:table,entityId:familyId,action:'erase_import_rows'});
  }
}
/** Do not let a queued old phone recreate a card after the contact has been removed. */
export function invalidateRemovedPhone(tx:HandlerTx, contactId:string, at:string) {
  const matches=PHONE_COLUMNS.map(c=>c+'=(SELECT phone_e164 FROM family_contacts WHERE id=?1)').join(' OR ');
  tx.run("UPDATE import_family_rows SET status='failed',reason_key='contact_removed',updated_at=?2,"+PERSONAL.import_family_rows.map(k=>k+'=NULL').join(',')+" WHERE status='pending' AND ("+matches+')',
    [contactId,at],{entity:'import_family_rows',entityId:contactId,action:'invalidate_removed_contact'});
}

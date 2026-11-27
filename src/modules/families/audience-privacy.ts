import type { HandlerTx } from '../../contracts/module';
import { FAMILY_AND_MERGED_SQL } from './queries';
export const AUDIENCE_PRIVATE=['audience_consent_state','audience_consent_method','audience_consent_evidence_ref'] as const;
export function mergeAudienceConsents(tx:HandlerTx,target:string,at:string){
 tx.run('UPDATE audience_contact_preferences SET deleted_at=?2,audience_revision=audience_revision+1,updated_at=?2 WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND deleted_at IS NULL',[target,at],{entity:'audience_contact_preferences',entityId:target,action:'merge_suspend'});
 tx.run('UPDATE audience_contact_preferences SET family_id=?1,audience_revision=audience_revision+1,updated_at=?2 WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND family_id<>?1',[target,at],{entity:'audience_contact_preferences',entityId:target,action:'merge_relocate'});
}
export function eraseAudienceConsents(tx:HandlerTx,f:string,at:string){
 tx.run('UPDATE audience_contact_preferences SET '+AUDIENCE_PRIVATE.map(k=>k+'=NULL').join(',')+',deleted_at=COALESCE(deleted_at,?2),audience_revision=audience_revision+1,updated_at=?2 WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND ('+AUDIENCE_PRIVATE.map(k=>k+' IS NOT NULL').join(' OR ')+')',[f,at],{entity:'audience_contact_preferences',entityId:f,action:'anonymize'});
}

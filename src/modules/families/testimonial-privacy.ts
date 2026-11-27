import type { HandlerTx } from '../../contracts/module';
import { FAMILY_AND_MERGED_SQL } from './queries';
export const TESTIMONIAL_PRIVATE=['testimonial_scope_key','testimonial_quote_text','testimonial_evidence_ref','testimonial_method'] as const;
export function mergeTestimonials(tx:HandlerTx,target:string,at:string){
  tx.run('UPDATE testimonial_consents SET deleted_at=?2,revision=revision+1,updated_at=?2 WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND deleted_at IS NULL',[target,at],{entity:'testimonial_consents',entityId:target,action:'merge_suspend'});
  tx.run('UPDATE testimonial_consents SET family_id=?1,revision=revision+1,updated_at=?2 WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND family_id<>?1',[target,at],{entity:'testimonial_consents',entityId:target,action:'merge_relocate'});
}
export function eraseTestimonials(tx:HandlerTx,f:string,at:string){
  tx.run('UPDATE testimonial_consents SET '+TESTIMONIAL_PRIVATE.map(k=>k+'=NULL').join(',')+',deleted_at=COALESCE(deleted_at,?2),revision=revision+1,updated_at=?2 WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND ('+TESTIMONIAL_PRIVATE.map(k=>k+' IS NOT NULL').join(' OR ')+')',[f,at],{entity:'testimonial_consents',entityId:f,action:'anonymize',after:{cleared:TESTIMONIAL_PRIVATE}});
}

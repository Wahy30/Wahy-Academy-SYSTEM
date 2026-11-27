// Same family-owned transaction, not a deferred privacy event.
import type { HandlerTx } from '../../contracts/module';
import { FAMILY_AND_MERGED_SQL } from './queries';
import { CONSENT_ORDER } from './referral-ask-queries';
export const ASK_PRIVATE=['referral_trigger_key','referral_trigger_ref_id','referral_report_version','referral_outcome'] as const;
export const CONSENT_PRIVATE=['referral_consent_state','referral_consent_method'] as const;
export function mergeReferralAsks(tx:HandlerTx,source:string,target:string,at:string){
  // The family merge has already marked source as merged in the same batch. Preserve asked_at/history; cancel all open work.
  const where='family_id IN '+FAMILY_AND_MERGED_SQL;
  tx.run("UPDATE referral_asks SET status='cancelled',revision=revision+1,updated_at=?2 WHERE "+where+" AND status IN ('suggested','asked') AND deleted_at IS NULL",[target,at],{entity:'referral_asks',entityId:target,action:'merge_cancel_open'});
  // Pick most restrictive current consent (withdrawn > declined > unknown > granted); retire others before relocation.
  tx.run('UPDATE referral_contact_preferences SET deleted_at=?2,revision=revision+1,updated_at=?2 WHERE '+where+' AND deleted_at IS NULL AND id<>(SELECT id FROM referral_contact_preferences WHERE '+where+' AND deleted_at IS NULL ORDER BY '+CONSENT_ORDER+' LIMIT 1)',[target,at],{entity:'referral_contact_preferences',entityId:target,action:'merge_consent_conservative'});
  // A grant cannot be transferred to a newly combined contact identity without reconfirmation.
  tx.run("UPDATE referral_contact_preferences SET referral_consent_state='unknown',referral_consent_method=NULL,revision=revision+1,updated_at=?2 WHERE "+where+" AND deleted_at IS NULL AND referral_consent_state='granted'",[target,at],{entity:'referral_contact_preferences',entityId:target,action:'merge_reconfirm_grant'});
  for(const table of ['referral_asks','referral_contact_preferences'])tx.run('UPDATE '+table+' SET family_id=?1,revision=revision+1,updated_at=?2 WHERE '+where+' AND family_id<>?1',[target,at],{entity:table,entityId:target,action:'merge',after:{source_family_id:source}});
}
export function eraseReferralAsks(tx:HandlerTx,familyId:string,at:string){
  for(const [table,cols] of [['referral_asks',ASK_PRIVATE],['referral_contact_preferences',CONSENT_PRIVATE]] as const){
    const extra=table==='referral_asks'?",status=CASE WHEN status IN ('suggested','asked') THEN 'cancelled' ELSE status END":'';
    tx.run('UPDATE '+table+' SET '+cols.map(k=>k+'=NULL').join(',')+extra+',revision=revision+1,updated_at=?2 WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND ('+cols.map(k=>k+' IS NOT NULL').join(' OR ')+')',[familyId,at],{entity:table,entityId:familyId,action:'anonymize',after:{cleared:cols}});
  }
}

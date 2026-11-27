import { FAMILY_AND_MERGED_SQL,scopeWhere } from './queries';
import type { Authorization } from '../../contracts/api';
import type { ConsentState,ConsentMethod,Trigger,Outcome } from './referral-ask-validation';
export interface AskRow{id:string;family_id:string;referral_trigger_key:Trigger|null;referral_trigger_ref_id:string|null;referral_report_version:number|null;referral_outcome:Outcome|null;status:'suggested'|'asked'|'closed'|'cancelled';asked_at:string|null;asked_by:string|null;referral_delivery_kind:'fake'|null;revision:number;created_at:string;updated_at:string}
export interface ConsentRow{id:string;family_id:string;referral_consent_state:ConsentState|null;referral_consent_method:ConsentMethod|null;recorded_at:string;recorded_by:string|null;revision:number}
export const LIVE_FAMILY='f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL';
export const FAMILY_OPEN_SQL='SELECT 1 FROM families f WHERE f.id=?1 AND '+LIVE_FAMILY;
export const FAMILY_CONTACTABLE_SQL=FAMILY_OPEN_SQL+' AND f.contact_opt_out=0';
export const ASK_COLS='a.id,a.family_id,a.referral_trigger_key,a.referral_trigger_ref_id,a.referral_report_version,a.referral_outcome,a.status,a.asked_at,a.asked_by,a.referral_delivery_kind,a.revision,a.created_at,a.updated_at';
export const CONSENT_COLS='id,family_id,referral_consent_state,referral_consent_method,recorded_at,recorded_by,revision';
export const CURRENT_CONSENT_SQL='SELECT '+CONSENT_COLS+' FROM referral_contact_preferences WHERE family_id=?1 AND deleted_at IS NULL';
export async function currentConsent(db:D1Database,familyId:string){return db.prepare(CURRENT_CONSENT_SQL).bind(familyId).first<ConsentRow>();}
export const CONSENT_ORDER="CASE referral_consent_state WHEN 'withdrawn' THEN 0 WHEN 'declined' THEN 1 WHEN 'unknown' THEN 2 WHEN 'granted' THEN 3 ELSE -1 END,recorded_at DESC,id";
export async function effectiveConsent(db:D1Database,familyId:string):Promise<ConsentState>{
  const c=await db.prepare('SELECT referral_consent_state FROM referral_contact_preferences WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND deleted_at IS NULL ORDER BY '+CONSENT_ORDER+' LIMIT 1').bind(familyId).first<{referral_consent_state:ConsentState|null}>();
  return c?.referral_consent_state??'unknown';
}
export const CONSENT_GRANTED_SQL="SELECT 1 WHERE EXISTS(SELECT 1 FROM referral_contact_preferences WHERE family_id=?1 AND deleted_at IS NULL AND referral_consent_state='granted') AND NOT EXISTS(SELECT 1 FROM referral_contact_preferences WHERE family_id IN "+FAMILY_AND_MERGED_SQL+" AND deleted_at IS NULL AND referral_consent_state IS NOT 'granted')";
export const CONSENT_NOT_DENIED_SQL="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM referral_contact_preferences WHERE family_id IN "+FAMILY_AND_MERGED_SQL+" AND deleted_at IS NULL AND (referral_consent_state IS NULL OR referral_consent_state IN ('declined','withdrawn')))";
export async function scopedAsk(db:D1Database,auth:Authorization,id:string){
  const s=scopeWhere(auth,'f.assignee_id');
  return db.prepare('SELECT '+ASK_COLS+' FROM referral_asks a JOIN families f ON f.id=a.family_id WHERE a.id=? AND a.deleted_at IS NULL AND '+LIVE_FAMILY+' AND '+s.sql).bind(id,...s.params).first<AskRow>();
}
export const ASK_REVISION_SQL='SELECT 1 FROM referral_asks WHERE id=?1 AND family_id=?2 AND revision=?3 AND status=?4 AND deleted_at IS NULL';

// Scope consent and effective state in the same read; no private projection after a separate unchecked family lookup.
export async function scopedConsent(db:D1Database,auth:Authorization,familyId:string){
  const s=scopeWhere(auth,'f.assignee_id'),cols=CONSENT_COLS.split(',').map(k=>'p.'+k).join(',');
  const sql='SELECT '+cols+',COALESCE((SELECT referral_consent_state FROM referral_contact_preferences WHERE family_id IN '+FAMILY_AND_MERGED_SQL+' AND deleted_at IS NULL ORDER BY '+CONSENT_ORDER+" LIMIT 1),'unknown') AS effective FROM families f LEFT JOIN referral_contact_preferences p ON p.family_id=f.id AND p.deleted_at IS NULL WHERE f.id=?1 AND "+LIVE_FAMILY+' AND '+s.sql;
  const r=await db.prepare(sql).bind(familyId,...s.params).first<ConsentRow&{effective:ConsentState}>();
  if(!r)return null;const {effective,...consent}=r;return {consent:consent.id===null?null:consent,effective};
}

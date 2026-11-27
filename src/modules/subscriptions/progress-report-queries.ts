import type { Authorization } from '../../contracts/api';
import { subscriptionScopeWhere } from './queries';
import type { ProgressContent,Level } from './progress-report-validation';

export type ProgressStatus='draft'|'submitted'|'reviewed'|'sent';
export interface ProgressPointer {id:string;subscription_id:string;family_id:string;child_id:string;teacher_id:string;month:string;current_version:number;revision:number;status:ProgressStatus;submitted_at:string|null;reviewed_at:string|null;reviewed_by:string|null;sent_to_parent_at:string|null;sent_by:string|null;created_at:string;updated_at:string}
export interface ProgressVersion {version_id:string;version:number;memorized_from:string|null;memorized_to:string|null;report_level_key:Level|null;rating:number|null;surah_completed:0|1|null;teacher_notes:string|null;correction_reason_key:string|null;version_created_at:string;version_created_by:string|null}
export type ProgressRow=ProgressPointer&ProgressVersion;
export interface ProgressSubscription {id:string;family_id:string;child_id:string;teacher_id:string}
export const LIVE_REPORT_FAMILY='f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL';
export const CURRENT_PROGRESS_JOIN=' FROM progress_reports r JOIN progress_report_versions v ON v.report_id=r.id AND v.version=r.current_version AND v.family_id=r.family_id AND v.subscription_id=r.subscription_id AND v.month=r.month JOIN families f ON f.id=r.family_id JOIN subscriptions s ON s.id=r.subscription_id AND s.family_id=r.family_id AND s.child_id=r.child_id AND s.teacher_id=r.teacher_id JOIN children c ON c.id=r.child_id AND c.family_id=r.family_id';
const VERSION_FIELDS='v.id AS version_id,v.version,v.memorized_from,v.memorized_to,v.report_level_key,v.rating,v.surah_completed,v.teacher_notes,v.correction_reason_key,v.created_at AS version_created_at,v.created_by AS version_created_by';
const CURRENT_FIELDS='r.id,r.subscription_id,r.family_id,r.child_id,r.teacher_id,r.month,r.current_version,r.revision,r.status,r.submitted_at,r.reviewed_at,r.reviewed_by,r.sent_to_parent_at,r.sent_by,r.created_at,r.updated_at,'+VERSION_FIELDS;
export async function currentProgress(db:D1Database,id:string,auth:Authorization):Promise<ProgressRow|null>{
  const scope=subscriptionScopeWhere(auth,'r');
  return db.prepare('SELECT '+CURRENT_FIELDS+CURRENT_PROGRESS_JOIN+' WHERE r.id=?1 AND r.deleted_at IS NULL AND v.deleted_at IS NULL AND s.deleted_at IS NULL AND c.deleted_at IS NULL AND '+LIVE_REPORT_FAMILY+' AND '+scope.sql).bind(id,...scope.params).first<ProgressRow>();
}
export async function reportVersions(db:D1Database,r:ProgressPointer,after:number,limit:number,auth:Authorization):Promise<ProgressVersion[]>{
  const scope=subscriptionScopeWhere(auth,'r');
  return (await db.prepare('SELECT '+VERSION_FIELDS+' FROM progress_report_versions v JOIN progress_reports r ON r.id=v.report_id AND r.family_id=v.family_id JOIN families f ON f.id=v.family_id JOIN subscriptions s ON s.id=r.subscription_id AND s.teacher_id=r.teacher_id AND s.family_id=r.family_id JOIN children c ON c.id=r.child_id AND c.family_id=r.family_id WHERE v.report_id=?1 AND v.family_id=?2 AND v.version>?3 AND v.version<=?4 AND v.deleted_at IS NULL AND r.deleted_at IS NULL AND s.deleted_at IS NULL AND c.deleted_at IS NULL AND '+LIVE_REPORT_FAMILY+' AND '+scope.sql+' ORDER BY v.version LIMIT ?'+(6+scope.params.length-1)).bind(r.id,r.family_id,after,r.current_version,...scope.params,limit).all<ProgressVersion>()).results;
}
export function contentOf(r:ProgressVersion):ProgressContent{return {memorized_from:r.memorized_from,memorized_to:r.memorized_to,report_level_key:r.report_level_key,rating:r.rating,surah_completed:r.surah_completed===null?null:r.surah_completed===1,teacher_notes:r.teacher_notes};}
export const ELIGIBLE_PROGRESS_SQL='SELECT 1 FROM subscriptions s JOIN families f ON f.id=s.family_id JOIN children c ON c.id=s.child_id AND c.family_id=s.family_id WHERE s.id=?1 AND s.family_id=?2 AND s.child_id=?3 AND s.teacher_id=?4 AND s.status=\'active\' AND s.deleted_at IS NULL AND c.deleted_at IS NULL AND s.start_date<=?5 AND s.start_date<?6 AND (s.end_date IS NULL OR (s.end_date>?5 AND s.end_date>?7)) AND '+LIVE_REPORT_FAMILY;
export const PROGRESS_REVISION_SQL='SELECT 1 FROM progress_reports WHERE id=?1 AND revision=?2 AND current_version=?3 AND status=?4 AND family_id=?5 AND deleted_at IS NULL';

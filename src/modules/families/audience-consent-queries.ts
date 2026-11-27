import { FAMILY_AND_MERGED_SQL } from './queries';
export const LIVE_AUDIENCE_FAMILY='f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL';
export const AUDIENCE_HEAD_SQL='SELECT id,audience_revision,audience_consent_state,deleted_at,audience_withdrawn_at FROM audience_contact_preferences WHERE family_id=?1 ORDER BY rowid DESC LIMIT 1';
export interface AudienceHead{id:string;audience_revision:number;audience_consent_state:'granted'|'withdrawn'|null;deleted_at:string|null;audience_withdrawn_at:string|null}
export async function audienceHead(db:D1Database,f:string){return db.prepare(AUDIENCE_HEAD_SQL).bind(f).first<AudienceHead>();}
export const AUDIENCE_LINEAGE_SQL='SELECT id FROM families WHERE id IN '+FAMILY_AND_MERGED_SQL+' ORDER BY id';

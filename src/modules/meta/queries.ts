import { FAMILY_AND_MERGED_SQL } from '../families/queries';
import type { Spend } from './validation';
import { FIELDS } from './validation';
export interface Stored extends Spend { id: string; created_at: string; updated_at: string; deleted_at: string | null }
export interface Lookup { idx: number; id: string | null; same: number; overlap: number }
const keyFields = ['date','account','campaign_id','adset_id','ad_id'] as const;
const extract = (k: string) => "json_extract(j.value,'$."+k+"')";
const keyEq = (alias: string) => keyFields.map(k=>alias+'.'+k+'='+extract(k)).join(' AND ');
const valuesEq = FIELDS.map(k=>'s.'+k+' IS '+extract(k)).join(' AND ');
const overlap = "x.date="+extract('date')+" AND x.account="+extract('account')+" AND x.deleted_at IS NULL AND NOT ("+keyEq('x')+") AND "
  + ['campaign_id','adset_id','ad_id'].map(k=>"(x."+k+"='' OR "+extract(k)+"='' OR x."+k+"="+extract(k)+")").join(' AND ');
const lookupSql = `SELECT CAST(j.key AS INTEGER) AS idx, s.id,
  CASE WHEN s.id IS NOT NULL AND s.deleted_at IS NULL AND ${valuesEq} THEN 1 ELSE 0 END AS same,
  EXISTS(SELECT 1 FROM ad_spend_daily x WHERE ${overlap}) AS overlap
  FROM json_each(?1) j LEFT JOIN ad_spend_daily s ON ${keyEq('s')}`;
export async function lookup(db: D1Database, rows: Spend[]): Promise<Lookup[]> {
  return (await db.prepare(lookupSql).bind(JSON.stringify(rows)).all<Lookup>()).results;
}
// A single transactional guard checks every planned key (including skipped rows) at commit time.
export const ASSERT_PLAN = `SELECT 1 WHERE NOT EXISTS (
  SELECT 1 FROM (${lookupSql}) v JOIN json_each(?1) p ON CAST(p.key AS INTEGER)=v.idx
  WHERE v.overlap<>0 OR (json_extract(p.value,'$.expected_id') IS NULL AND v.id IS NOT NULL)
    OR (json_extract(p.value,'$.expected_id') IS NOT NULL AND (v.id IS NOT json_extract(p.value,'$.expected_id') OR v.same<>1))
)`;
export async function listRows(db: D1Database, from: string, to: string, account: string | null, afterDate: string, afterId: string, limit: number) {
  // Fixed SQL alternatives keep the date index usable; no interpolated user input.
  const cols = ['id',...FIELDS,'created_at','updated_at'].join(',');
  const base = 'SELECT '+cols+' FROM ad_spend_daily WHERE deleted_at IS NULL AND date>=?1 AND date<?2 AND (date,id)>(?3,?4)';
  const sql = account === null ? base+' ORDER BY date,id LIMIT ?5' : base+' AND account=?6 ORDER BY date,id LIMIT ?5';
  const params = [from,to,afterDate,afterId,limit,...(account===null?[]:[account])];
  return (await db.prepare(sql).bind(...params).all<Omit<Stored,'deleted_at'>>()).results;
}

// ===== المرحلة ٣: CAPI والجماهير (قراءة بس من جداول families/billing/subscriptions) =====
export type AudienceKey = 'paid' | 'current';
export interface FamilyCapiFacts { closed: boolean; anonymized: boolean; optOut: boolean; email: string | null; phone: string | null; fromAd: boolean; ctwaClid: string | null }
/** اللي CAPI محتاجه عن الأسرة وقت الإرسال بس: الإيميل والرقم الأساسي (بيتشفروا فورًا) وأول لمسة إعلان. مفيش أي بيانات طفل. */
export async function familyCapiFacts(db: D1Database, familyId: string): Promise<FamilyCapiFacts | null> {
  const f = await db.prepare('SELECT merged_into_id, deleted_at, anonymized_at, contact_opt_out, ads_opt_out, email FROM families WHERE id = ?1').bind(familyId)
    .first<{ merged_into_id: string | null; deleted_at: string | null; anonymized_at: string | null; contact_opt_out: number; ads_opt_out: number; email: string | null }>();
  if (!f) return null;
  const phone = await db.prepare(
    `SELECT phone_e164 FROM family_contacts WHERE family_id = ?1 AND deleted_at IS NULL AND phone_e164 IS NOT NULL ORDER BY is_primary DESC, created_at, id LIMIT 1`,
  ).bind(familyId).first<{ phone_e164: string }>();
  const touch = await db.prepare(
    `SELECT ctwa_clid FROM ads_attribution WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND touch = 'first' AND deleted_at IS NULL ORDER BY clicked_at, id LIMIT 1`,
  ).bind(familyId).first<{ ctwa_clid: string | null }>();
  return {
    // بند التشديد ٢: قناة الإعلانات بتتقفل بأي منع (رسايل أو إعلانات) — الأشد أمانًا.
    closed: !!f.merged_into_id || !!f.deleted_at, anonymized: !!f.anonymized_at, optOut: f.contact_opt_out === 1 || f.ads_opt_out === 1,
    email: f.email, phone: phone?.phone_e164 ?? null, fromAd: !!touch, ctwaClid: touch?.ctwa_clid ?? null,
  };
}
const ROOTS = "WITH RECURSIVE family_roots(id, family_id) AS (SELECT id, id FROM families WHERE merged_into_id IS NULL UNION SELECT f.id, r.family_id FROM families f JOIN family_roots r ON f.merged_into_id = r.id)";
const ELIGIBLE = "f.merged_into_id IS NULL AND f.deleted_at IS NULL AND f.anonymized_at IS NULL AND f.contact_opt_out = 0 AND f.ads_opt_out = 0";
const MEMBER: Record<AudienceKey, string> = {
  // دفعت مرة على الأقل (أي كارت اتدمج فيها) — بذرة المشابه ١٪.
  paid: "EXISTS (SELECT 1 FROM payments p JOIN family_roots r ON r.id = p.family_id WHERE r.family_id = f.id AND p.kind = 'payment' AND p.deleted_at IS NULL)",
  // عميل حالي: اشتراك نشط أو موقوف مؤقتًا — للاستبعاد من الإعلانات.
  current: "EXISTS (SELECT 1 FROM subscriptions s JOIN family_roots r ON r.id = s.family_id WHERE r.family_id = f.id AND s.status IN ('active', 'paused') AND s.deleted_at IS NULL)",
};
export async function audienceFamiliesPage(db: D1Database, key: AudienceKey, afterId: string, limit: number) {
  return (await db.prepare(
    `${ROOTS} SELECT f.id AS family_id, f.email,
       (SELECT c.phone_e164 FROM family_contacts c WHERE c.family_id = f.id AND c.deleted_at IS NULL AND c.phone_e164 IS NOT NULL ORDER BY c.is_primary DESC, c.created_at, c.id LIMIT 1) AS phone
     FROM families f WHERE ${ELIGIBLE} AND ${MEMBER[key]} AND f.id > ?1 ORDER BY f.id LIMIT ?2`,
  ).bind(afterId, limit).all<{ family_id: string; email: string | null; phone: string | null }>()).results;
}
export async function audienceFamiliesCount(db: D1Database, key: AudienceKey): Promise<number> {
  return (await db.prepare(`${ROOTS} SELECT COUNT(*) AS n FROM families f WHERE ${ELIGIBLE} AND ${MEMBER[key]}`).first<{ n: number }>())?.n ?? 0;
}

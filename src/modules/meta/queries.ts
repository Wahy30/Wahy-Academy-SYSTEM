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

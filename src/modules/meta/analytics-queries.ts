// One bounded D1 batch for a fixed synthetic month/account. Only read the existing spend table.
import { CATALOG,FIXTURE,DIM_FIELDS,ACADEMY_FIELDS,matchesDimension,matchesAcademy,type StoredDimension,type StoredAcademy } from './analytics-fixtures';
import { conflict,forbidden,minor,type AnalyticsAccount,type AnalyticsMonth } from './analytics-validation';
import { ANALYTICS_MIN_SETTING,ANALYTICS_MIN_DEFAULT,ANALYTICS_MIN_MAX } from './analytics-settings';
export interface SpendRow{campaign_id:string;adset_id:string;ad_id:string;currency:'USD'|'EGP';spend:number;spend_charged:number|null;impressions:number;conversations:number;leads:number}
export interface AnalyticsLeaf{dimension:StoredDimension;academy:StoredAcademy;spend:SpendRow[]}
function range(m:AnalyticsMonth){const next=Number(m.slice(5))+1;return [m+'-01',m.slice(0,5)+String(next).padStart(2,'0')+'-01'];}
const EXACT="s.campaign_id=json_extract(j.value,'$[0]') AND s.adset_id=json_extract(j.value,'$[1]') AND s.ad_id=json_extract(j.value,'$[2]')";
const ANCESTOR="s.ad_id='' AND (s.campaign_id='' OR s.campaign_id=json_extract(j.value,'$[0]')) AND (s.adset_id='' OR s.adset_id=json_extract(j.value,'$[1]'))";
export async function analyticsSnapshot(db:D1Database,actor:{userId:string;role:string},m:AnalyticsMonth,a:AnalyticsAccount){
 const catalog=CATALOG.filter(d=>d.analytics_account===a),currency=a==='usd'?'USD':'EGP',keys=JSON.stringify(catalog.map(d=>[d.analytics_campaign_key,d.analytics_adset_key,d.analytics_ad_key])),[from,to]=range(m);
 const base=" FROM ad_spend_daily s WHERE s.deleted_at IS NULL AND s.account=?1 AND s.date>=?2 AND s.date<?3 AND EXISTS(SELECT 1 FROM json_each(?4) j WHERE ";
 const [config,dims,academic,spend,parent]=await db.batch([
  db.prepare("SELECT (SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL) AS raw FROM users WHERE id=?2 AND role=?3 AND active=1 AND deleted_at IS NULL").bind(ANALYTICS_MIN_SETTING,actor.userId,actor.role),
  db.prepare('SELECT id,'+DIM_FIELDS.join(',')+',deleted_at FROM ad_analytics_dimensions WHERE analytics_fixture_key=?1 AND analytics_account=?2 LIMIT ?3').bind(FIXTURE,a,catalog.length+1),
  db.prepare('SELECT id,analytics_dimension_id,analytics_fixture_key,analytics_month,analytics_currency,'+ACADEMY_FIELDS.join(',')+',deleted_at FROM ad_analytics_fixture_monthly WHERE analytics_fixture_key=?1 AND analytics_month=?2 AND analytics_currency=?3 LIMIT ?4').bind(FIXTURE,m,currency,catalog.length+1),
  db.prepare('SELECT s.campaign_id,s.adset_id,s.ad_id,s.currency,s.spend,s.spend_charged,s.impressions,s.conversations,s.leads'+base+EXACT+') LIMIT ?5').bind(a,from,to,keys,catalog.length*31+1),
  db.prepare('SELECT 1'+base+ANCESTOR+') LIMIT 1').bind(a,from,to,keys),
 ]);
 const c=config?.results?.[0] as {raw:string|null}|undefined;if(!c)return forbidden();
 let k:unknown=ANALYTICS_MIN_DEFAULT;
 try{if(c.raw!==null)k=JSON.parse(c.raw);}catch{return conflict('analytics privacy setting unavailable');}
 if(typeof k!=='number'||!Number.isSafeInteger(k)||k<ANALYTICS_MIN_DEFAULT||k>ANALYTICS_MIN_MAX)return conflict('analytics privacy setting unavailable');
 const ds=(dims?.results??[]) as unknown as StoredDimension[],ars=(academic?.results??[]) as unknown as StoredAcademy[],ss=(spend?.results??[]) as unknown as SpendRow[];
 if(ds.length!==catalog.length||ars.length!==catalog.length||ss.length>catalog.length*31||parent?.results?.length)return conflict('incomplete fixture or ambiguous spend grain');
 for(const s of ss){
  if(s.currency!==currency||a==='usd'&&s.spend_charged!==null||a==='egp'&&s.spend_charged===null)return conflict('analytics currency mismatch');
  for(const n of [s.spend,s.impressions,s.conversations,s.leads,...(s.spend_charged===null?[]:[s.spend_charged])])minor(n);
 }
 const leaves:AnalyticsLeaf[]=catalog.map(d=>{
  const dimension=ds.find(x=>matchesDimension(x,d));if(!dimension)return conflict('fictional analytics dimension changed');
  const academy=ars.find(x=>matchesAcademy(x,dimension,m));if(!academy)return conflict('fictional analytics aggregate changed');
  return {dimension,academy,spend:ss.filter(s=>s.campaign_id===d.analytics_campaign_key&&s.adset_id===d.analytics_adset_key&&s.ad_id===d.analytics_ad_key)};
 });
 return {leaves,minimum:k};
}

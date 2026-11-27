import { cairoToday } from '../../shared/time';
import { WEEKLY_SETTINGS,WEEKLY_DAILY_MAX,weeklyConfig,type WeeklyRaw } from './weekly-summary-settings';
import { WEEKLY_ACTOR_SQL,weeklyForbidden,weeklyConflict,type WeeklyActor,type WeeklyCtx } from './weekly-summary-validation';
import { WEEKLY_CATALOG,weeklyFixture } from './weekly-summary-fixtures';
import { COUNT_KEYS,protectWeeklyCounts,sameWeeklyCounts,type WeeklyCounts } from './weekly-summary-policy';
import type { Language } from './draft-engine';
export type WeeklyAction='proposed'|'regenerated'|'approved'|'rejected';
export type WeeklyStatus='pending'|'approved'|'rejected';
export type WeekFixture=ReturnType<typeof weeklyFixture>;
export interface WeeklyRow{id:string;weekly_start:string;weekly_revision:number;weekly_version:number;weekly_language:Language;weekly_action:WeeklyAction;weekly_status:WeeklyStatus;weekly_creator_id:string;weekly_expires_at:string;created_at:string}
interface FixtureRow{id:string;weekly_start:string;weekly_end:string;weekly_catalog_key:string}
type ReleaseRow=WeeklyCounts&{id:string;weekly_start:string;weekly_floor:number};
const F='assistant_weekly_fixtures',L='assistant_weekly_release_ledger',H='assistant_weekly_summary_history';
const settingSql='SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL';
const settingsKeys=Object.keys(WEEKLY_SETTINGS) as (keyof typeof WEEKLY_SETTINGS)[];
const usageSql="SELECT COUNT(*) FROM (SELECT 1 FROM "+H+" WHERE weekly_day=?1 AND weekly_action IN ('proposed','regenerated') LIMIT "+(WEEKLY_DAILY_MAX+1)+")";
const overlapSql='SELECT 1 FROM '+L+' r JOIN '+F+' f ON f.weekly_start=r.weekly_start WHERE f.weekly_start<>?1 AND f.weekly_start<?2 AND f.weekly_end>?1';
const historyCols='id,weekly_start,weekly_revision,weekly_version,weekly_language,weekly_action,weekly_status,weekly_creator_id,weekly_expires_at,created_at';
export async function weeklySnapshot(ctx:WeeklyCtx,actor:WeeklyActor,f:WeekFixture){
 const day=cairoToday(ctx.now);
 if(day<f.end)return weeklyConflict();
 const [live,settings,fixture,release,latest,first,usage,overlap]=await ctx.db.batch([
  ctx.db.prepare(WEEKLY_ACTOR_SQL).bind(actor.userId,actor.role),
  ctx.db.prepare('SELECT '+settingsKeys.map((k,i)=>'(SELECT value_json FROM settings WHERE key=?'+(i+1)+' AND deleted_at IS NULL) AS "'+k+'"').join(',')).bind(...settingsKeys.map(k=>WEEKLY_SETTINGS[k])),
  ctx.db.prepare('SELECT id,weekly_start,weekly_end,weekly_catalog_key FROM '+F+' WHERE weekly_start=?1').bind(f.start),
  ctx.db.prepare('SELECT id,weekly_start,weekly_floor,'+COUNT_KEYS.join(',')+' FROM '+L+' WHERE weekly_start=?1').bind(f.start),
  ctx.db.prepare('SELECT '+historyCols+' FROM '+H+' WHERE weekly_start=?1 ORDER BY weekly_revision DESC LIMIT 1').bind(f.start),
  ctx.db.prepare('SELECT '+historyCols+' FROM '+H+' WHERE weekly_start=?1 AND weekly_revision=1').bind(f.start),
  ctx.db.prepare('SELECT ('+usageSql+') AS used').bind(day),
  ctx.db.prepare(overlapSql+' LIMIT 1').bind(f.start,f.end),
 ]);
 if(!live?.results?.length)return weeklyForbidden();
 const raw=settings?.results?.[0] as unknown as WeeklyRaw|undefined;
 if(!raw)return weeklyConflict();
 const config=weeklyConfig(raw);if(!config.enabled)return weeklyForbidden();
 const used=(usage?.results?.[0] as {used?:number}|undefined)?.used;
 if(typeof used!=='number'||!Number.isSafeInteger(used)||used<0||!overlap)return weeklyConflict();
 const fr=(fixture?.results?.[0]??null) as unknown as FixtureRow|null,r=(release?.results?.[0]??null) as unknown as ReleaseRow|null,h=(latest?.results?.[0]??null) as unknown as WeeklyRow|null,p=(first?.results?.[0]??null) as unknown as WeeklyRow|null;
 if(!fixture||!release||!latest||!first||!!fr!==!!r||!!r!==!!h||!!h!==!!p||overlap.results.length)return weeklyConflict();
 const current=protectWeeklyCounts(f.atoms,config.floor);
 let counts:WeeklyCounts=current;
 if(r&&fr){
  if(fr.weekly_catalog_key!==WEEKLY_CATALOG||fr.weekly_start!==f.start||fr.weekly_end!==f.end||r.weekly_start!==f.start)return weeklyConflict();
  // Immutable initial disclosure: verify against trusted source and original floor. Never enrich a prior release.
  const original=protectWeeklyCounts(f.atoms,r.weekly_floor);
  if(!sameWeeklyCounts(original,r)||COUNT_KEYS.some(k=>r[k]!==null&&current[k]!==r[k]))return weeklyConflict();
  counts=original;
 }
 return {day,raw,config,used,fixture:fr,release:r,latest:h,first:p,counts};
}
export type WeeklySnapshot=Awaited<ReturnType<typeof weeklySnapshot>>;
export function guardWeeklyWrite(ctx:WeeklyCtx,actor:WeeklyActor,f:WeekFixture,s:WeeklySnapshot,consume:boolean){
 ctx.tx.assert(WEEKLY_ACTOR_SQL,[actor.userId,actor.role]);
 for(const k of settingsKeys)ctx.tx.assert('SELECT 1 WHERE ('+settingSql+') IS ?2',[WEEKLY_SETTINGS[k],s.raw[k]]);
 ctx.tx.assert('SELECT 1 WHERE NOT EXISTS('+overlapSql+')',[f.start,f.end]);
 if(s.latest&&s.release&&s.fixture){
  ctx.tx.assert('SELECT 1 FROM '+H+' WHERE id=?1 AND weekly_start=?2 AND weekly_revision=?3 AND NOT EXISTS(SELECT 1 FROM '+H+' WHERE weekly_start=?2 AND weekly_revision>?3)',[s.latest.id,f.start,s.latest.weekly_revision]);
  ctx.tx.assert('SELECT 1 FROM '+L+' WHERE id=?1 AND weekly_start=?2',[s.release.id,f.start]);
  ctx.tx.assert('SELECT 1 FROM '+F+' WHERE id=?1 AND weekly_start=?2',[s.fixture.id,f.start]);
 }else{
  for(const t of [F,L,H])ctx.tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM '+t+' WHERE weekly_start=?1)',[f.start]);
 }
 if(consume)ctx.tx.assert('SELECT 1 WHERE ('+usageSql+')<?2',[s.day,s.config.limit]);
}

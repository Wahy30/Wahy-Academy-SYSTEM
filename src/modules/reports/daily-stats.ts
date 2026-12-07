// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import type { DailyHook, HandlerTx, JobRunner, PeriodicHook } from '../../contracts/module';
import { STAGE_KEYS, type StageKey } from '../../contracts/types';
import { CAIRO_TZ, cairoToday, isIsoDate, zonedToUtc } from '../../shared/time';
import { funnelCounts, type FunnelCounts } from '../pipeline/queries';
import { INITIAL_STAGE } from '../pipeline/keys';
import { firstConversationCounts } from './first-conversation';

const DAY=86_400_000, MAX_DAYS=31;
export const DAILY_STATS_JOB='reports.dailyStats';
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*DAY).toISOString().slice(0,10);
const countDays=(from:string,to:string)=>(Date.parse(to)-Date.parse(from))/DAY;
const metricNames=[...STAGE_KEYS,'converted'] as const;
type Metric=typeof metricNames[number];
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export type FunnelBasis='event_date'|'first_conversation';
interface Window { statDate:string; days:number; fromIso:string; toIso:string; utcDays:string; keys:string; prefix:string; basis:FunnelBasis }
function windowOf(from:string,to:string,basis:FunnelBasis):Window {
  const days=countDays(from,to);
  if(!isIsoDate(from)||!isIsoDate(to)||!Number.isInteger(days)||days<1||days>MAX_DAYS)throw Error('invalid daily stats window');
  const fromIso=zonedToUtc(from,'00:00',CAIRO_TZ).toISOString(),toIso=zonedToUtc(to,'00:00',CAIRO_TZ).toISOString();
  // A UTC boundary day may include facts outside the Cairo interval: extra invalidation is safe.
  const dates=Array.from({length:countDays(fromIso.slice(0,10),toIso.slice(0,10))+1},(_,i)=>shift(fromIso.slice(0,10),i));
  const prefix=(basis==='event_date'?'funnel.v1.':'funnel.cohort.v2.')+days+'.';
  return {statDate:shift(to,-1),days,fromIso,toIso,utcDays:JSON.stringify(dates),keys:JSON.stringify(metricNames.map(k=>prefix+k)),prefix,basis};
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// stage_history is append-only except audited merge moves / note redaction (0008 and pipeline/handlers).
// New source rows have increasing SQLite rowids. Every merge transfer has a same-batch audit row.
// The sum of the two monotone watermarks changes on any relevant append or any merge.
// No person identifier or source row is returned; only a technical integer version is persisted.
// Assumes normal Tx writes, canonical UTC timestamps and no out-of-band rowid reassignment.
const VERSION_SQL=`SELECT COALESCE(MAX((SELECT rowid FROM stage_history WHERE substr(at,1,10)=d.value ORDER BY rowid DESC LIMIT 1)),0)
  + COALESCE((SELECT rowid FROM audit_log WHERE entity='stage_history' AND action='merge' ORDER BY rowid DESC LIMIT 1),0) AS version
  FROM json_each(?1) d`;
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Cohort outcomes can change after their creation window. Conservative global append watermarks,
// plus the synchronous family merge audit (not the delayed pipeline transfer). Normal Tx writes only.
const COHORT_VERSION_SQL=`SELECT COALESCE((SELECT rowid FROM families ORDER BY rowid DESC LIMIT 1),0)
  + COALESCE((SELECT rowid FROM stage_history ORDER BY rowid DESC LIMIT 1),0)
  + COALESCE((SELECT rowid FROM audit_log WHERE entity='families' AND action='merge' ORDER BY rowid DESC LIMIT 1),0) AS version`;
const sourceVersion=(w:Window)=>w.basis==='event_date'?{sql:VERSION_SQL,args:[w.utcDays]}:{sql:COHORT_VERSION_SQL,args:[]};
const sourceCounts=(db:D1Database,w:Window)=>w.basis==='event_date'?funnelCounts(db,w.fromIso,w.toIso):firstConversationCounts(db,w.fromIso,w.toIso);
interface Cell { version:number; metric_key:string|null; value:number|null }
interface Snapshot { version:number; counts:FunnelCounts|null }
async function snapshot(db:D1Database,w:Window):Promise<Snapshot> {
  // Exact indexed cell seeks, and the source watermark in the same SQL snapshot; never aggregate source rows on GET.
  const v=sourceVersion(w);
  const rows=(await db.prepare(`SELECT v.version,s.metric_key,s.value FROM (${v.sql}) v CROSS JOIN json_each(?) k
    LEFT JOIN daily_stats s ON s.stat_date=? AND s.metric_key=k.value AND COALESCE(s.currency,'')='' AND s.source_version=v.version`)
    .bind(...v.args,w.keys,w.statDate).all<Cell>()).results;
  const version=rows[0]?.version;
  if(version===undefined||!Number.isSafeInteger(version)||version<0)throw Error('invalid daily stats source version');
  if(rows.length!==metricNames.length||rows.some(r=>r.version!==version||r.metric_key===null||r.value===null||!Number.isSafeInteger(r.value)||r.value<0))return {version,counts:null};
  const cells=new Map(rows.map(r=>[r.metric_key!.slice(w.prefix.length) as Metric,r.value!]));
  if(metricNames.some(k=>!cells.has(k)))return {version,counts:null};
  if(w.basis==='first_conversation'&&[...cells.values()].some(n=>n>cells.get(INITIAL_STAGE)!))return {version,counts:null};
  const entered:Partial<Record<StageKey,number>>={};
  for(const key of STAGE_KEYS){const count=cells.get(key)!;if(count>0)entered[key]=count;}
  return {version,counts:{entered,converted:cells.get('converted')!}};
}
export async function readFunnelSummary(db:D1Database,from:string,to:string,basis:FunnelBasis='event_date'):Promise<FunnelCounts|null>{
  return (await snapshot(db,windowOf(from,to,basis))).counts;
}

/** قرار أحمد ٧ ديسمبر ٢٠٢٦: التقرير الأسبوعي مكانش بيعرض غير «مش متاح» لما الملخص اليومي لسه ما اتحسبش.
 *  بنحسب لحظيًا من نفس المصدر (نفس استعلامات اليوم) بدل ما نسيب الشاشة معلّقة على job. */
export async function liveFunnelCounts(db:D1Database,from:string,to:string,basis:FunnelBasis='event_date'):Promise<FunnelCounts>{
  return sourceCounts(db,windowOf(from,to,basis));
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Monitor the actively prioritized MTD window, not every rotating historical window.
export async function readCurrentFunnelFreshness(db:D1Database,today:string){
  const w=windowOf(today.slice(0,7)+'-01',shift(today,1),'event_date');
  const rows=(await db.prepare(`SELECT v.version,k.value AS metric_key,
    CASE WHEN EXISTS (SELECT 1 FROM daily_stats s WHERE s.stat_date=?3 AND s.metric_key=k.value AND COALESCE(s.currency,'')='') THEN ?3
      ELSE (SELECT MAX(s.stat_date) FROM daily_stats s WHERE s.stat_date<?3 AND s.metric_key=k.value AND COALESCE(s.currency,'')='') END AS last_stat_date,
    EXISTS (SELECT 1 FROM daily_stats s WHERE s.stat_date=?3 AND s.metric_key=k.value AND COALESCE(s.currency,'')='' AND s.source_version=v.version) AS source_current
    FROM (${VERSION_SQL}) v CROSS JOIN json_each(?2) k`).bind(w.utcDays,w.keys,w.statDate).all<{version:number;metric_key:string;last_stat_date:string|null;source_current:number}>()).results;
  if(rows.length!==metricNames.length||rows.some(r=>!Number.isSafeInteger(r.version)||r.version<0))throw Error('invalid daily stats health snapshot');
  return {window_days:w.days,metrics:rows.map(r=>({metric_key:r.metric_key,last_stat_date:r.last_stat_date,source_current:r.last_stat_date===today?r.source_current===1:null}))};
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// A period DISTINCT is not additive across days. Anchor an exact 1..31 day trailing window on its last Cairo day;
// use length in the controlled metric key, not a family identifier or a per-entity table.
export async function writeFunnelSummary(db:D1Database,tx:HandlerTx,from:string,to:string,basis:FunnelBasis='event_date'):Promise<boolean>{
  const w=windowOf(from,to,basis),prior=await snapshot(db,w);
  if(prior.counts!==null)return false;
  const direct=await sourceCounts(db,w);
  const cells=metricNames.map(key=>({key:w.prefix+key,value:key==='converted'?direct.converted:(direct.entered[key]??0)}));
  if(cells.some(c=>!Number.isSafeInteger(c.value)||c.value<0))throw Error('invalid funnel source counts');
  // Fence changes between source read and atomic publication. All cells and their audit commit together.
  const v=sourceVersion(w);
  tx.assert('SELECT 1 FROM ('+v.sql+') WHERE version=?',[...v.args,prior.version]);
  tx.run(`INSERT INTO daily_stats(stat_date,metric_key,currency,value,source_version)
    SELECT ?1,json_extract(value,'$.key'),NULL,json_extract(value,'$.value'),?2 FROM json_each(?3)`,
    [w.statDate,prior.version,JSON.stringify(cells)],{entity:'daily_stats',entityId:w.statDate+':'+w.prefix+prior.version,action:'create',after:{stat_date:w.statDate,window_days:w.days,source_version:prior.version,metric_count:cells.length}});
  return true;
}
// Independent recompute against the unchanged owning query, never on the HTTP read path.
export async function verifyFunnelSummary(db:D1Database,from:string,to:string,basis:FunnelBasis='event_date'):Promise<boolean|null>{
  const w=windowOf(from,to,basis),stored=await snapshot(db,w);
  if(stored.counts===null)return null;
  const direct=await sourceCounts(db,w),after=await snapshot(db,w);
  if(after.version!==stored.version||after.counts===null)return null;
  return stored.counts.converted===direct.converted&&STAGE_KEYS.every(k=>(stored.counts!.entered[k]??0)===(direct.entered[k]??0));
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Only existing Cron hooks and Jobs. One exact window per invocation; newest historical days first.
// Current month-to-date gets every other five-minute slot, remaining slots rotate current-day windows.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Independent hooks/jobs isolate cohort failures from the existing event-date report.
export const COHORT_STATS_JOB='reports.firstConversationStats';
const refresh=(basis:FunnelBasis):PeriodicHook=>async({env,tx,now})=>{
  const today=cairoToday(now),to=shift(today,1),slot=Math.floor(now.getTime()/300_000);
  const from=slot%2===0?today.slice(0,7)+'-01':shift(to,-(Math.floor(slot/2)%MAX_DAYS+1));
  await writeFunnelSummary(env.DB,tx,from,to,basis);
};
export const refreshCurrentFunnel=refresh('event_date'),refreshCurrentCohort=refresh('first_conversation');
const activeSweep="SELECT 1 FROM jobs WHERE type=?1 AND deleted_at IS NULL AND (status IN ('queued','running') OR (status='done' AND json_extract(payload_json,'$.last')=?2)) LIMIT 1";
const schedule=(basis:FunnelBasis):DailyHook=>async({env,tx,today})=>{
  const type=basis==='event_date'?DAILY_STATS_JOB:COHORT_STATS_JOB,last=shift(today,-1),args=[type,last];
  if(await env.DB.prepare(activeSweep).bind(...args).first())return;
  const oldest=await env.DB.prepare(basis==='event_date'?'SELECT at FROM stage_history ORDER BY at LIMIT 1':'SELECT created_at AS at FROM families ORDER BY created_at LIMIT 1').first<{at:string}>();
  const floor=shift(today,-MAX_DAYS),oldestAt=oldest?new Date(oldest.at):null;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it. A malformed source date must not stop the sweep: fall back to the floor.
  const first=oldestAt&&!Number.isNaN(oldestAt.getTime())?cairoToday(oldestAt):floor;
  tx.assert('SELECT 1 WHERE NOT EXISTS ('+activeSweep+')',args);
  tx.enqueueJob(type,{first:first<floor?first:floor,last});
};
export const scheduleFunnelBackfill=schedule('event_date'),scheduleCohortBackfill=schedule('first_conversation');
const BACKFILL_WINDOWS_PER_TICK=8, BACKFILL_BUDGET_MS=15_000;
const backfill=(basis:FunnelBasis):JobRunner=>async(job,{env,tx})=>{
  const p=job.payload as {first?:unknown;last?:unknown}|null;
  if(!p||!isIsoDate(p.first)||!isIsoDate(p.last)||p.first>p.last)throw Error('invalid daily stats job');
  let day=p.last,length=1;
  if(job.cursor!==null){
    const match=/^(\d{4}-\d{2}-\d{2}):(\d{1,2})$/.exec(job.cursor);
    if(!match||!isIsoDate(match[1])||match[1]!<p.first||match[1]!>p.last)throw Error('invalid daily stats cursor');
    day=match[1]!;length=Number(match[2]);
    if(length<1||length>MAX_DAYS)throw Error('invalid daily stats cursor');
  }
  // ٥ ديسمبر ٢٠٢٦ (قرار أحمد/المنسق): نافذة واحدة كل ٥ دقايق كانت بتخلّي المدى الكامل ~٩٦٠ نافذة ≈ ٨٠ ساعة.
  // دلوقتي لحد BACKFILL_WINDOWS_PER_TICK نافذة في التشغيلة بميزانية زمنية، **بنفس الحساب حرفيًا** (مفيش تغيير
  // في أي نافذة ولا في طريقة حسابها) — بس الـjob بيخلص أسرع.
  const started=Date.now();
  let processed=0;
  for(;;){
    await writeFunnelSummary(env.DB,tx,shift(day,1-length),shift(day,1),basis);
    processed++;
    if(day===p.first&&length===MAX_DAYS)return {cursor:null,done:true,processed};
    if(length===MAX_DAYS){day=shift(day,-1);length=1;}else{length++;}
    if(processed>=BACKFILL_WINDOWS_PER_TICK||Date.now()-started>=BACKFILL_BUDGET_MS)return {cursor:day+':'+length,done:false,processed};
  }
};
export const runFunnelBackfill=backfill('event_date'),runCohortBackfill=backfill('first_conversation');

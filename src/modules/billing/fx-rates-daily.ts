// M43: daily automatic USD→EGP rate. Runs ONLY from the daily cron. Append-only: inserts a row per day (accepted, held or carried); never updates or deletes.
// A manual rate is never superseded here. Held rows are ignored by every reader.
import type { DailyHook } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { systemAlertStatements } from '../../worker/alerts';
import { fetchAllRates } from '../../integrations/fx-rates';
import { FX_SOURCES,decideRate,isStale,pctDiff,AGREE_PCT } from './fx-rate-sources';
import { DIRECTION_BOUNDS,idOnlySql } from './exchange-rates';
import { sha256 } from './validation';
import { enabledFxCodes } from './fx-settings';
// تدقيق ٣٠ M4/N1: مرجع الترحيل/القفز آخر صف سليم جوه حدود الاتجاه — صف موروث زبالة ميتقارنش عليه ولا يتنسخ في carried (نسخه كان بيفشل أصلًا على حارس الإدراج ويعطّل الكرون).
const LAST=`SELECT id,rate_scaled,effective_date,carried_from_date,status FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND status<>'held' AND effective_date<=?1 AND rate_scaled BETWEEN ${DIRECTION_BOUNDS['USD:EGP']![0]} AND ${DIRECTION_BOUNDS['USD:EGP']![1]} ORDER BY effective_date DESC,id DESC LIMIT 1`;
interface Last{id:string;rate_scaled:number;effective_date:string;carried_from_date:string|null;status:string}
export const fxRatesDaily:DailyHook=async ctx=>{
  if(ctx.env.APP_ENV==='local')return; // local runs and other modules' tests never reach the public rate sources
  const db=ctx.env.DB,today=ctx.today,at=ctx.now.toISOString();
  const alert=(key:string,title:string)=>db.batch(systemAlertStatements(db,{dedupeKey:`fx_rate:${key}:${today}`,title,actor:'cron:daily',now:ctx.now}));
  const today_row=await db.prepare("SELECT status,rate_scaled FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND effective_date=?1 AND status<>'held' AND rate_scaled BETWEEN "+DIRECTION_BOUNDS['USD:EGP']![0]+" AND "+DIRECTION_BOUNDS['USD:EGP']![1]+" ORDER BY id DESC LIMIT 1").bind(today).first<{status:string;rate_scaled:number}>();
  // A validated or manual rate for today stays. A manual rate is never superseded: we only compare it with the source and alert on a gap over 1%.
  if(today_row&&today_row.status==='accepted')return;
  const last=await db.prepare(LAST).bind(today).first<Last>(),enabled=new Set(await enabledFxCodes(db)),results=await fetchAllRates(today,FX_SOURCES.filter(x=>enabled.has(x.code)));
  // The original accepted date, preserved across carry chains, drives the staleness check so an old rate cannot be carried forever.
  const origin=last?last.carried_from_date??last.effective_date:null;
  const valid=results.filter(r=>r.ok).map(r=>({code:r.code,rate_scaled:r.rate_scaled!})),d=decideRate(valid,last?.rate_scaled??null);
  const raw=JSON.stringify({results:results.map(r=>({code:r.code,rate_scaled:r.rate_scaled,error:r.error??null})),decision:d.status==='accepted'?'accepted':d.reason});
  const insert=async(status:'accepted'|'held'|'carried',rate:number,source:string,carried:string|null)=>{
    let key=await sha256(`fx_auto:${today}:${status}`);
    // A legacy out-of-bounds row that already owns the automatic key must not block a valid replacement: use a distinct key derived from that row's id (append-only, deterministic, no row edited).
    const keyed=await db.prepare(`SELECT id,rate_scaled FROM exchange_rates WHERE idempotency_key_hash=?1`).bind(key).first<{id:string;rate_scaled:number}>();
    if(keyed&&(keyed.rate_scaled<DIRECTION_BOUNDS['USD:EGP']![0]||keyed.rate_scaled>DIRECTION_BOUNDS['USD:EGP']![1]))key=await sha256(`fx_auto:${today}:${status}:replaces:${keyed.id}`);
    // A manual rate recorded while the fetch was in flight must win: recheck at commit, never supersede it.
    if(status!=='held')ctx.tx.assert("SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND effective_date=?1 AND status='manual' AND rate_scaled BETWEEN "+DIRECTION_BOUNDS['USD:EGP']![0]+" AND "+DIRECTION_BOUNDS['USD:EGP']![1]+")",[today], 'exchange_rate_changed');
    // تدقيق ٣٢ M5: أساس المقارنة (آخر صف سليم) لازم يفضل نفسه وقت الـ commit — سعر يدوي بتاريخ رجعي ظهر أثناء الجلب يبطل القرار (الكرون بيفشل مغلق ويتعاد في الدورة الجاية).
    if(last)ctx.tx.assert(`SELECT 1 WHERE (${idOnlySql(LAST)})=?2`,[today,last.id], 'exchange_rate_changed');
    else ctx.tx.assert(`SELECT 1 WHERE NOT EXISTS(${LAST})`,[today], 'exchange_rate_changed');
    ctx.tx.run("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status,fetched_at,raw,carried_from_date) VALUES(?1,'USD','EGP',?2,?3,1000000,?4,?5,'cron:daily',?6,?7,?5,?8,?9)",
      [ulid(),today,rate,key,at,source,status,raw,carried],{entity:'exchange_rates',entityId:'auto:'+today,action:'create',after:{effective_date:today,status,source}});
  };
  if(today_row?.status==='manual'){const c=decideRate(valid,null);if(c.status==='accepted'&&pctDiff(c.rate_scaled,today_row.rate_scaled)>AGREE_PCT)await alert('manual_gap','السعر اليدوي لليوم مختلف عن المصدر الآلي بأكتر من ١٪ — راجعه');return;}
  if(d.status==='accepted'){await insert('accepted',d.rate_scaled,d.sources.join('+'),null);return;}
  const held=valid[0]?.rate_scaled;
  if(d.reason==='jump_over_3pct_needs_owner'&&held&&!await db.prepare("SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND effective_date=?1 AND status='held' LIMIT 1").bind(today).first())await insert('held',held,valid[0]!.code,null);
  await alert(d.reason,d.reason==='jump_over_3pct_needs_owner'?'سعر الصرف اتغيّر أكتر من ٣٪. محتاج تأكيد المالك قبل ما يتستخدم.':'سعر الصرف التلقائي مجاش أو المصادر مش متفقة — السعر السابق مستمر');
  // Carry the last usable rate forward so reports keep working; a carried row never replaces a real or manual rate for that day.
  // A carried row already recorded for today stays as is (a recovered accepted rate above supersedes it); re-running never duplicates it.
  if(last&&today_row?.status!=='carried'&&d.reason!=='jump_over_3pct_needs_owner'&&!isStale(origin,today))await insert('carried',last.rate_scaled,'carried',origin);
  else if(isStale(origin,today))await alert('stale','سعر الصرف قديم (أكتر من ٥ أيام) — ادخل سعر يدوي أو راجع المصادر');
};

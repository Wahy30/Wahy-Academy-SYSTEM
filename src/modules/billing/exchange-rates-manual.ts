// M45: manual USD→EGP rate. Owner only (the owner session is already 2FA-verified at login). Append-only; never superseded, changed or deleted automatically.
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import type { Ctx } from './service';
import { fields,date,ledgerAuth,guardActor } from './ledger-common';
import { correctionKey } from './correction-common';
import { invalid,conflict } from './validation';
import { scaleRate,JUMP_PCT,FX_SCALE } from './fx-rate-sources';
import { DIRECTION_BOUNDS,idOnlySql } from './exchange-rates';
const SOURCES=['cbe','bank','other'] as const;
const LAST=`SELECT id,rate_scaled FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND status<>'held' AND effective_date<=?1 AND rate_scaled BETWEEN ${DIRECTION_BOUNDS['USD:EGP']![0]} AND ${DIRECTION_BOUNDS['USD:EGP']![1]} ORDER BY effective_date DESC,id DESC LIMIT 1`;
const NEXT=`SELECT id,rate_scaled FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND status<>'held' AND effective_date>?1 AND rate_scaled BETWEEN ${DIRECTION_BOUNDS['USD:EGP']![0]} AND ${DIRECTION_BOUNDS['USD:EGP']![1]} ORDER BY effective_date ASC,id DESC LIMIT 1`;
export interface ManualRate{id:string;effective_date:string;rate_scaled:number;source:string;reference:string;status:'manual'}
export async function recordManualRate(ctx:Ctx,input:unknown):Promise<ManualRate>{
  const actor=await ledgerAuth(ctx,true),v=fields(input,['effective_date','rate','source','reference','confirm_large_change','idempotency_key']);
  const day=date(v.effective_date),rate=scaleRate(v.rate);
  if(day>cairoToday(ctx.now))return invalid('exchange rate date cannot be in the future');
  if(rate===null)return invalid('rate must be a number between 5 and 500');
  if(Math.abs((v.rate as number)*FX_SCALE-rate)>1e-4)return invalid('rate allows at most 6 decimal places');
  if(typeof v.source!=='string'||!(SOURCES as readonly string[]).includes(v.source))return invalid('rate source required: cbe, bank or other');
  if(typeof v.reference!=='string'||v.reference.trim().length<3||v.reference.length>500)return invalid('rate reference of 3 to 500 characters required');
  if(typeof v.confirm_large_change!=='boolean')return invalid('confirm_large_change must be boolean');
  const key=await correctionKey('manual_rate',v.idempotency_key);
  const old=await ctx.db.prepare("SELECT id,effective_date,rate_scaled,source,reference FROM exchange_rates WHERE idempotency_key_hash=?1").bind(key).first<{id:string;effective_date:string;rate_scaled:number;source:string;reference:string}>();
  if(old){if(old.effective_date!==day||old.rate_scaled!==rate||old.source!=='manual_'+v.source||old.reference!==v.reference)return conflict('manual rate replay differs');return {...old,status:'manual'};}
  // Only when the automatic rate is missing: no validated automatic rate for that day.
  if(await ctx.db.prepare("SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND effective_date=?1 AND status='accepted' AND source NOT LIKE 'manual%' AND rate_scaled BETWEEN "+DIRECTION_BOUNDS['USD:EGP']![0]+" AND "+DIRECTION_BOUNDS['USD:EGP']![1]+"").bind(day).first())return conflict('an automatic rate is available for that day');
  // One manual rate per day and source (any value, any idempotency key): the table is append-only, so a second value would be an unreviewable silent override. Held rows are automatic holds and are not counted.
  if(await ctx.db.prepare("SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND effective_date=?1 AND source=?2 AND status='manual' AND rate_scaled BETWEEN "+DIRECTION_BOUNDS['USD:EGP']![0]+" AND "+DIRECTION_BOUNDS['USD:EGP']![1]+"").bind(day,'manual_'+v.source).first())return conflict('a manual rate for that day and source is already recorded: use another day or source','duplicate_record');
  const last=await ctx.db.prepare(LAST).bind(day).first<{id:string;rate_scaled:number}>(),next=await ctx.db.prepare(NEXT).bind(day).first<{id:string;rate_scaled:number}>();
  // Compare with the nearest rate on both sides: a back-dated rate must not jump away from a later rate either.
  const far=(o:{rate_scaled:number}|null)=>!!o&&Math.abs(rate-o.rate_scaled)*100/o.rate_scaled>JUMP_PCT;
  if((far(last)||far(next))&&v.confirm_large_change!==true)return conflict('rate differs from the neighbouring rate by more than 3%: explicit confirmation required');
  // تدقيق ٣٠ M3: إعادة فحص عند الـ commit — سعر آلي مقبول أو آخر-سعر جديد ظهر أثناء الكتابة يلغيها (نفس نمط fx-rates-daily).
  ctx.tx.assert("SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND effective_date=?1 AND status='accepted' AND source NOT LIKE 'manual%' AND rate_scaled BETWEEN "+DIRECTION_BOUNDS['USD:EGP']![0]+" AND "+DIRECTION_BOUNDS['USD:EGP']![1]+")",[day], 'exchange_rate_changed');
  if(last)ctx.tx.assert(`SELECT 1 WHERE (${idOnlySql(LAST)})=?2`,[day,last.id], 'exchange_rate_changed');
  else ctx.tx.assert(`SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND status<>'held' AND effective_date<=?1 AND rate_scaled BETWEEN ${DIRECTION_BOUNDS['USD:EGP']![0]} AND ${DIRECTION_BOUNDS['USD:EGP']![1]})`,[day], 'exchange_rate_changed');
  if(next)ctx.tx.assert(`SELECT 1 WHERE (${idOnlySql(NEXT)})=?2`,[day,next.id], 'exchange_rate_changed');
  else ctx.tx.assert(`SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND status<>'held' AND effective_date>?1 AND rate_scaled BETWEEN ${DIRECTION_BOUNDS['USD:EGP']![0]} AND ${DIRECTION_BOUNDS['USD:EGP']![1]})`,[day], 'exchange_rate_changed');
  ctx.tx.assert("SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND effective_date=?1 AND source=?2 AND status='manual' AND rate_scaled BETWEEN "+DIRECTION_BOUNDS['USD:EGP']![0]+" AND "+DIRECTION_BOUNDS['USD:EGP']![1]+")",[day,'manual_'+v.source], 'exchange_rate_changed');
  guardActor(ctx,actor);
  const id=ulid(),at=ctx.now.toISOString(),source='manual_'+v.source;
  ctx.tx.run("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status,fetched_at,reference) VALUES(?1,'USD','EGP',?2,?3,1000000,?4,?5,?6,?7,'manual',NULL,?8)",
    [id,day,rate,key,at,ctx.tx.actor,source,v.reference],{entity:'exchange_rates',entityId:id,action:'create',after:{effective_date:day,source,status:'manual',reference:v.reference}});
  try{await ctx.tx.commit();}catch(e){if(/billing_exchange_rate_conflict|UNIQUE constraint failed: exchange_rates|SQLITE_BUSY|database is locked|D1_ERROR[^\n]*(busy|locked)/i.test(String(e)))return conflict('exchange rate changed; retry exact request','record_changed');throw e;}
  return {id,effective_date:day,rate_scaled:rate,source,reference:v.reference,status:'manual'};
}
/** Manual-rate days per month, for report flags and system health. */
export async function readManualRateDays(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const v=fields(input,['period']);
  if(typeof v.period!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(v.period))return invalid('period must be YYYY-MM');
  // تدقيق ٣٠ M5: عد الأيام استعلام مستقل — لو عدّينا على صفوف التفاصيل المحدودة بـ ١٠٠، يوم ورا الحد كان بيضيع من العدد.
  const days=await ctx.db.prepare("SELECT COUNT(DISTINCT effective_date) AS n FROM exchange_rates WHERE status='manual' AND substr(effective_date,1,7)=?1").bind(v.period).first<{n:number}>();
  const rows=(await ctx.db.prepare("SELECT effective_date,rate_scaled,source,reference FROM exchange_rates WHERE status='manual' AND substr(effective_date,1,7)=?1 ORDER BY effective_date,id LIMIT 100").bind(v.period).all<{effective_date:string;rate_scaled:number;source:string;reference:string}>()).results;
  return {period:v.period,manual_days:days?.n??0,rates:rows};
}

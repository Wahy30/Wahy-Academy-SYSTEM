// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// reviewed by ChatGPT and Gemini only, not an independent human review
import type { Currency } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import type { Ctx } from './service';
import { fields,date,sourceId,ledgerAuth,guardActor } from './ledger-common';
import { currency,correctionKey } from './correction-common';
import { invalid,conflict } from './validation';
export const FX_RATE_SCALE=1_000_000;
// t21: الحدود نفسها بتاعة fx-rate-sources (5..500 بالوحدة الكبرى)، و provenance يدوي صريح بس —
// ممنوع انتحال مصدر تلقائي أو حالة accepted عشان اليوم مايتقفلش على سعر ملفّق.
const MIN_SCALED_RATE=5_000_000,MAX_SCALED_RATE=500_000_000;
const MANUAL_SOURCES=['manual_cbe','manual_bank','manual_other'] as const;
interface RatePair{from_currency:Currency;to_currency:Currency;effective_date:string}
interface RateFacts extends RatePair{rate_scaled:number;source:string;status:'manual';reference:string}
export interface ExchangeRate extends RateFacts{id:string;rate_scale:number;created_at:string;created_by:string}
const PAIR=['from_currency','to_currency','effective_date'] as const;
const COLS='id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,source,status,reference,created_at,created_by';
function pair(v:Record<string,unknown>):RatePair{
  const from_currency=currency(v.from_currency),to_currency=currency(v.to_currency);
  if(from_currency===to_currency)return invalid('exchange currencies must differ');
  return {from_currency,to_currency,effective_date:date(v.effective_date)};
}
function facts(v:Record<string,unknown>,today:string):RateFacts{
  const p=pair(v),n=v.rate_scaled;
  if(p.effective_date>today)return invalid('exchange rate date cannot be in the future');
  if(typeof n!=='number'||!Number.isSafeInteger(n)||n<MIN_SCALED_RATE||n>MAX_SCALED_RATE)return invalid('scaled rate must be an integer between 5000000 and 500000000');
  if(typeof v.source!=='string'||!(MANUAL_SOURCES as readonly string[]).includes(v.source))return invalid('manual rate source provenance required');
  if(typeof v.reference!=='string'||v.reference.trim().length<3||v.reference.length>500)return invalid('rate reference of 3 to 500 characters required');
  return {...p,rate_scaled:n,source:v.source,status:'manual',reference:v.reference.trim()};
}
const byKey=(db:D1Database,key:string)=>db.prepare(`SELECT ${COLS} FROM exchange_rates WHERE idempotency_key_hash=?1`).bind(key).first<ExchangeRate>();
export async function createExchangeRate(ctx:Ctx,input:unknown):Promise<ExchangeRate>{
  const actor=await ledgerAuth(ctx,true),v=fields(input,[...PAIR,'rate_scaled','source','reference','idempotency_key']),f=facts(v,cairoToday(ctx.now)),key=await correctionKey('exchange_rate',v.idempotency_key),old=await byKey(ctx.db,key);
  if(old){if(old.created_by!==ctx.tx.actor||old.rate_scale!==FX_RATE_SCALE||old.rate_scaled!==f.rate_scaled||old.source!==f.source||old.status!==f.status||old.reference!==f.reference||PAIR.some(k=>old[k]!==f[k]))return conflict('exchange rate replay differs');return old;}
  const row:ExchangeRate={id:ulid(),...f,rate_scale:FX_RATE_SCALE,created_at:ctx.now.toISOString(),created_by:ctx.tx.actor};
  guardActor(ctx,actor);
  ctx.tx.run('INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,source,status,reference,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)',[row.id,row.from_currency,row.to_currency,row.effective_date,row.rate_scaled,row.rate_scale,row.source,row.status,row.reference,key,row.created_at,row.created_by],{entity:'exchange_rates',entityId:row.id,action:'create',after:row});
  try{await ctx.tx.commit();}catch(e){if(/billing_exchange_rate_conflict|billing_exchange_rate_invalid_or_missing_provenance|UNIQUE constraint failed: exchange_rates/i.test(String(e)))return conflict('exchange rate changed; retry exact request');throw e;}
  return row;
}
export async function readExchangeRate(ctx:Ctx,id:unknown):Promise<ExchangeRate>{
  await ledgerAuth(ctx);const row=await ctx.db.prepare(`SELECT ${COLS} FROM exchange_rates WHERE id=?1`).bind(sourceId(id)).first<ExchangeRate>();
  if(!row)return conflict('exchange rate unavailable');return row;
}
// Exact pair/date only. No latest, inverse, fallback, conversion or approved-rate semantics.
export async function readExchangeRates(ctx:Ctx,input:unknown):Promise<ExchangeRate[]>{
  await ledgerAuth(ctx);const p=pair(fields(input,PAIR));
  const rows=(await ctx.db.prepare(`SELECT ${COLS} FROM exchange_rates WHERE from_currency=?1 AND to_currency=?2 AND effective_date=?3 ORDER BY id LIMIT 101`).bind(p.from_currency,p.to_currency,p.effective_date).all<ExchangeRate>()).results;
  if(rows.length>100)return conflict('exchange rate history exceeds read limit');return rows;
}
/** M5: newest effective dates first, for the rate table screen. Exact pair only; no conversion, inverse or fallback. */
export async function listExchangeRates(ctx:Ctx,input:unknown):Promise<ExchangeRate[]>{
  await ledgerAuth(ctx);const v=fields(input,['from_currency','to_currency','limit']),p=pair({...v,effective_date:'2000-01-01'}),limit=v.limit;
  if(typeof limit!=='number'||!Number.isSafeInteger(limit)||limit<1||limit>100)return invalid('invalid exchange rate limit');
  return (await ctx.db.prepare(`SELECT ${COLS} FROM exchange_rates WHERE from_currency=?1 AND to_currency=?2 AND status<>'held' ORDER BY effective_date DESC,id DESC LIMIT ?3`).bind(p.from_currency,p.to_currency,limit).all<ExchangeRate>()).results;
}

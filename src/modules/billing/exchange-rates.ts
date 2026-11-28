// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// reviewed by ChatGPT and Gemini only, not an independent human review
import type { Currency } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import type { Ctx } from './service';
import { fields,date,sourceId,ledgerAuth,guardActor } from './ledger-common';
import { currency,correctionKey } from './correction-common';
import { invalid,conflict } from './validation';
export const FX_RATE_SCALE=1_000_000;
interface RatePair{from_currency:Currency;to_currency:Currency;effective_date:string}
interface RateFacts extends RatePair{rate_scaled:number}
export interface ExchangeRate extends RateFacts{id:string;rate_scale:number;created_at:string;created_by:string}
const PAIR=['from_currency','to_currency','effective_date'] as const;
const COLS='id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,created_at,created_by';
function pair(v:Record<string,unknown>):RatePair{
  const from_currency=currency(v.from_currency),to_currency=currency(v.to_currency);
  if(from_currency===to_currency)return invalid('exchange currencies must differ');
  return {from_currency,to_currency,effective_date:date(v.effective_date)};
}
function facts(v:Record<string,unknown>):RateFacts{
  const p=pair(v),n=v.rate_scaled;
  if(typeof n!=='number'||!Number.isSafeInteger(n)||n<=0)return invalid('positive scaled integer rate required');
  return {...p,rate_scaled:n};
}
const byKey=(db:D1Database,key:string)=>db.prepare(`SELECT ${COLS} FROM exchange_rates WHERE idempotency_key_hash=?1`).bind(key).first<ExchangeRate>();
export async function createExchangeRate(ctx:Ctx,input:unknown):Promise<ExchangeRate>{
  const actor=await ledgerAuth(ctx),v=fields(input,[...PAIR,'rate_scaled','idempotency_key']),f=facts(v),key=await correctionKey('exchange_rate',v.idempotency_key),old=await byKey(ctx.db,key);
  if(old){if(old.created_by!==ctx.tx.actor||old.rate_scale!==FX_RATE_SCALE||old.rate_scaled!==f.rate_scaled||PAIR.some(k=>old[k]!==f[k]))return conflict('exchange rate replay differs');return old;}
  const row:ExchangeRate={id:ulid(),...f,rate_scale:FX_RATE_SCALE,created_at:ctx.now.toISOString(),created_by:ctx.tx.actor};
  guardActor(ctx,actor);
  ctx.tx.run('INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)',[row.id,row.from_currency,row.to_currency,row.effective_date,row.rate_scaled,row.rate_scale,key,row.created_at,row.created_by],{entity:'exchange_rates',entityId:row.id,action:'create',after:row});
  try{await ctx.tx.commit();}catch(e){if(/billing_exchange_rate_conflict|UNIQUE constraint failed: exchange_rates/i.test(String(e)))return conflict('exchange rate changed; retry exact request');throw e;}
  return row;
}
export async function readExchangeRate(ctx:Ctx,id:unknown):Promise<ExchangeRate>{
  await ledgerAuth(ctx);const row=await ctx.db.prepare(`SELECT ${COLS} FROM exchange_rates WHERE id=?1`).bind(sourceId(id)).first<ExchangeRate>();
  if(!row)return conflict('exchange rate unavailable');return row;
}
// Exact pair/date history. No fallback or conversion on this existing interface.
export async function readExchangeRates(ctx:Ctx,input:unknown):Promise<ExchangeRate[]>{
  await ledgerAuth(ctx);const p=pair(fields(input,PAIR));
  const rows=(await ctx.db.prepare(`SELECT ${COLS} FROM exchange_rates WHERE from_currency=?1 AND to_currency=?2 AND effective_date=?3 ORDER BY id LIMIT 101`).bind(p.from_currency,p.to_currency,p.effective_date).all<ExchangeRate>()).results;
  if(rows.length>100)return conflict('exchange rate history exceeds read limit');return rows;
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// B26/Q12: latest effective date, then latest appended row for that date.
async function latest(db:D1Database,p:RatePair):Promise<ExchangeRate>{
  const row=await db.prepare(`SELECT ${COLS} FROM exchange_rates WHERE from_currency=?1 AND to_currency=?2 AND effective_date<=?3 ORDER BY effective_date DESC,rowid DESC LIMIT 1`).bind(p.from_currency,p.to_currency,p.effective_date).first<ExchangeRate>();
  if(!row||!Number.isSafeInteger(row.rate_scaled)||row.rate_scaled<=0||row.rate_scale!==FX_RATE_SCALE)return conflict('exchange rate unavailable');
  return row;
}
export async function readLatestExchangeRate(ctx:Ctx,input:unknown):Promise<ExchangeRate>{
  await ledgerAuth(ctx);return latest(ctx.db,pair(fields(input,PAIR)));
}
export async function convertToCurrency(ctx:Ctx,input:unknown):Promise<{amount_minor:number;currency:Currency;exchange_rate_id:string}>{
  await ledgerAuth(ctx);
  const v=fields(input,[...PAIR,'amount_minor']),p=pair(v),n=v.amount_minor;
  if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0)return invalid('non-negative integer minor units required');
  const r=await latest(ctx.db,p),scale=BigInt(r.rate_scale),product=BigInt(n)*BigInt(r.rate_scaled);
  const rounded=(product*2n+scale)/(scale*2n);
  if(rounded>BigInt(Number.MAX_SAFE_INTEGER))return conflict('converted amount exceeds safe integer range');
  return {amount_minor:Number(rounded),currency:p.to_currency,exchange_rate_id:r.id};
}

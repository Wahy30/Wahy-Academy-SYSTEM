// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Money logic reviewed by ChatGPT and Gemini only, not an independent human review.
import { env as workerEnv } from 'cloudflare:workers';
import { REASON_TEXT } from '../../shared/reason-text';
import type { Currency } from '../../contracts/types';
import type { Ctx } from './service';
import { fields,ledgerAuth,guardActor } from './ledger-common';
import { conflict,invalid } from './validation';
import { ApiError } from '../../contracts/api';

interface Price {id:string;package_id:string;currency:Currency;amount:number;effective_from:string;updated_at:string;confirmed_by:string|null;confirmed_at:string|null}
const PRICE_SQL='SELECT id,package_id,currency,amount,effective_from,updated_at,confirmed_by,confirmed_at FROM price_list WHERE id=?1 AND deleted_at IS NULL';
// Existing seeds have stable textual IDs (pl_staging_*), not ULIDs.
function priceId(v:unknown):string{if(typeof v!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/.test(v))return invalid('invalid price reference');return v;}
async function price(db:D1Database,id:string){const p=await db.prepare(PRICE_SQL).bind(id).first<Price>();if(!p)throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');return p;}
export async function readPriceConfirmation(ctx:Ctx,id:unknown){await ledgerAuth(ctx);return price(ctx.db,priceId(id));}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Only the live owner can attest to the exact displayed price version; no client-supplied actor or confirmation time.
export async function confirmPrice(ctx:Ctx,id:unknown,input:unknown){
  const actor=await ledgerAuth(ctx,true),p=await price(ctx.db,priceId(id)),v=fields(input,['package_id','currency','amount','effective_from','expected_updated_at']);
  if(p.confirmed_by!==null||p.confirmed_at!==null)return conflict('price already confirmed');
  if(!Number.isSafeInteger(p.amount)||p.amount<=0||v.package_id!==p.package_id||v.currency!==p.currency||v.amount!==p.amount||v.effective_from!==p.effective_from||v.expected_updated_at!==p.updated_at)return conflict('price changed; reload before confirmation');
  guardActor(ctx,actor);
  ctx.tx.assert('SELECT 1 FROM price_list WHERE id=?1 AND package_id=?2 AND currency=?3 AND amount=?4 AND effective_from=?5 AND updated_at=?6 AND deleted_at IS NULL AND confirmed_by IS NULL AND confirmed_at IS NULL',[p.id,p.package_id,p.currency,p.amount,p.effective_from,p.updated_at], 'price_changed');
  const at=ctx.now.toISOString(),after={confirmed_by:actor[0]!,confirmed_at:at,updated_at:at};
  ctx.tx.run('UPDATE price_list SET confirmed_by=?2,confirmed_at=?3,updated_at=?3 WHERE id=?1',[p.id,after.confirmed_by,at],{entity:'price_list',entityId:p.id,action:'confirm',before:p,after:{...p,...after}});
  try{await ctx.tx.commit();}catch(e){if(e instanceof ApiError&&e.code==='conflict'||/billing_price_confirmation_/i.test(String(e)))return conflict('price confirmation conflict');throw e;}
  return {...p,...after};
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Existing APP_ENV is trusted from request bindings; direct Worker service callers use the actual runtime binding.
// Explicit missing/unknown request environment is not replaced by a permissive default.
function permitsUnconfirmed(ctx:Ctx){const value='appEnv' in ctx?ctx.appEnv:workerEnv.APP_ENV;return value==='local'||value==='staging';}
const ALL_CONFIRMED="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM json_each(?1) j LEFT JOIN subscriptions s ON s.id=j.value LEFT JOIN price_list p ON p.id=s.price_list_id AND p.package_id=s.package_id AND p.currency=s.currency AND p.deleted_at IS NULL WHERE p.id IS NULL OR p.confirmed_by IS NULL OR p.confirmed_at IS NULL)";
export async function guardConfirmedInvoicePrices(ctx:Ctx,subscriptionIds:string[]){
  if(permitsUnconfirmed(ctx))return;
  const args=[JSON.stringify(subscriptionIds)];
  if(!await ctx.db.prepare(ALL_CONFIRMED).bind(...args).first())return conflict('invoice requires confirmed subscription prices');
  ctx.tx.assert(ALL_CONFIRMED,args, 'price_changed');
}

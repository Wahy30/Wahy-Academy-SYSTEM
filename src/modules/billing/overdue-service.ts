// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Money logic reviewed by ChatGPT and Gemini only, not an independent human review.
import { CURRENCIES,type Currency } from '../../contracts/types';
import { addDays,cairoToday,isIsoDate } from '../../shared/time';
import { guardActor,ledgerAuth } from './ledger-common';
import { planOverdueMarkers,readOverdueSettings } from './overdue-planner';
import { LIVE_FAMILY_SQL } from './queries';
import { invalid,conflict } from './validation';
import type { Ctx } from './service';
const LIMIT=50;
const ELIGIBLE=`FROM invoices i WHERE i.currency=?1 AND i.due_date<?2 AND i.created_at<=?3 AND i.deleted_at IS NULL AND i.status IN ('open','partial') AND EXISTS (${LIVE_FAMILY_SQL.replace('?1','i.family_id')}) AND NOT EXISTS (SELECT 1 FROM events e WHERE e.name='invoice.overdue' AND json_extract(e.payload_json,'$.invoiceId')=i.id)`;
interface Candidate{id:string;family_id:string;due_date:string;status:string}

// Service only. Fresh transaction per invocation; repeat bounded batches until empty.
export async function emitOverdueInvoices(ctx:Ctx,currency:Currency){
  const actor=await ledgerAuth(ctx);
  if(!CURRENCIES.includes(currency))return invalid('explicit supported currency required');
  if(!(ctx.now instanceof Date)||!Number.isFinite(ctx.now.getTime()))return invalid('invalid overdue clock');
  const day=cairoToday(ctx.now);
  if(!isIsoDate(day))return invalid('invalid Cairo date');
  // B04 decided by delegation (revocable): the grace comes from finance.overdue_grace_days (registry default 7), never a hardcoded 0.
  const settings=await readOverdueSettings(ctx.db),grace=settings['finance.overdue_grace_days'];
  const cutoff=addDays(day,-grace);
  if(!isIsoDate(cutoff))return invalid('invalid overdue grace');
  const args=[currency,cutoff,ctx.now.toISOString()];
  const {results}=await ctx.db.prepare('SELECT i.id,i.family_id,i.due_date,i.status '+ELIGIBLE+' ORDER BY i.due_date,i.id LIMIT '+LIMIT).bind(...args).all<Candidate>();
  const plan=planOverdueMarkers(results.map(i=>({...i,recorded_markers:[]})),ctx.now,settings);
  if(plan.skipped.length||plan.markers.length!==results.length)return conflict('overdue invoice facts unavailable');
  guardActor(ctx,actor);
  for(const i of results){
    ctx.tx.assert('SELECT 1 '+ELIGIBLE+' AND i.id=?4 AND i.family_id=?5 AND i.due_date=?6',[...args,i.id,i.family_id,i.due_date], 'invoice_changed');
    ctx.tx.emit('invoice.overdue',{invoiceId:i.id,familyId:i.family_id});
  }
  const {eventIds}=await ctx.tx.commit();
  return {currency,event_ids:eventIds};
}

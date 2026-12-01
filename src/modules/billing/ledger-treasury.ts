// M8 gateway fee, M9 opening balance, M10 internal transfer: fixed-shape journals built here, never free-form input.
// Each posts through postJournal (period locks, balance and account rules apply). Totals stay in integer minor units per currency.
import { CURRENCIES,type Currency } from '../../contracts/types';
import { cairoToday } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import { invalid,conflict,isId } from './validation';
import type { Ctx } from './service';
import { fields,date,ledgerAuth,guardActor,ledgerConflict } from './ledger-common';
import { postJournal,stageJournal } from './ledger-posting';

export const OPENING_DATE='2026-12-01';
const cur=(v:unknown):Currency=>CURRENCIES.includes(v as Currency)?v as Currency:invalid('explicit supported currency required');
const amt=(v:unknown):number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0?v:invalid('positive integer minor units required');
interface Acct{id:string;account_type:string;active:number;is_cash_type:number;code:string}
async function cashAccount(ctx:Ctx,id:unknown,what:string):Promise<Acct>{
  if(typeof id!=='string'||!id)return invalid(what+' account required');
  const a=await ctx.db.prepare('SELECT id,code,account_type,active,is_cash_type FROM ledger_accounts WHERE id=?1').bind(id).first<Acct>();
  if(!a||a.active!==1||a.account_type!=='asset'||a.is_cash_type!==1)return conflict(what+' account must be an active cash, bank or gateway account');
  return a;
}
const line=(account_id:string,currency:Currency,debit:number,credit:number,category_version_id:string|null=null)=>({account_id,category_version_id,currency,debit,credit,reverses_line_id:null});

/** M9: owner only. The opening balance of an account is the net of its opening journals (all dated 2026-12-01).
 * Setting a new amount posts only the difference as one more opening journal; earlier journals are never edited. */
const OPENING_NET=`SELECT COALESCE(SUM(l.debit-l.credit),0) AS net FROM journal_entries e JOIN journal_lines l ON l.entry_id=e.id
  WHERE e.source_type='opening_balance' AND e.status='posted' AND e.currency=?2 AND l.account_id=?1`;
export async function setOpeningBalance(ctx:Ctx,input:unknown){
  const args=await ledgerAuth(ctx,true);
  const v=fields(input,['account_id','currency','amount']),a=await cashAccount(ctx,v.account_id,'opening'),c=cur(v.currency);
  const amount=typeof v.amount==='number'&&Number.isSafeInteger(v.amount)&&v.amount>=0?v.amount:invalid('nonnegative integer minor units required');
  const net=(await ctx.db.prepare(OPENING_NET).bind(a.id,c).first<{net:number}>())!.net,delta=amount-net;
  if(delta===0)return {journal_id:null,changed:false,amount};
  guardActor(ctx,args);
  ctx.tx.assert('SELECT 1 WHERE ('+OPENING_NET.replace('AS net','')+')=?3',[a.id,c,net]);
  const up=delta>0,m=Math.abs(delta);
  const r=await stageJournal(ctx,{source_type:'opening_balance',source_id:ulid(),posting_kind:'opening',posting_date:OPENING_DATE,currency:c,reversal_of:null,
    lines:[line(a.id,c,up?m:0,up?0:m),line('la_opening_equity',c,up?0:m,up?m:0)]});
  try{await ctx.tx.commit();}catch(e){if(ledgerConflict(e))return conflict('opening balance changed meanwhile; reload and retry');throw e;}
  return {journal_id:r.journal_id,changed:true,amount};
}
/** Read: current opening balances (net of opening journals) per account and currency. */
export async function listOpeningBalances(ctx:Ctx){
  await ledgerAuth(ctx,true);
  const rows=(await ctx.db.prepare(`SELECT l.account_id,e.currency,SUM(l.debit-l.credit) AS amount FROM journal_entries e JOIN journal_lines l ON l.entry_id=e.id
    WHERE e.source_type='opening_balance' AND e.status='posted' AND l.account_id<>'la_opening_equity' GROUP BY l.account_id,e.currency HAVING SUM(l.debit-l.credit)<>0 ORDER BY l.account_id,e.currency LIMIT 200`).all()).results;
  return {opening_date:OPENING_DATE,balances:rows};
}

/** M10: owner or admin. Moves money between two cash-type accounts of one currency; nothing is created or lost. */
export async function transferBetweenAccounts(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);
  const v=fields(input,['transfer_id','from_account_id','to_account_id','currency','amount','posting_date']);
  if(!isId(v.transfer_id))return invalid('transfer_id must be a ULID');
  if(v.from_account_id===v.to_account_id)return invalid('transfer needs two different accounts');
  const from=await cashAccount(ctx,v.from_account_id,'source'),to=await cashAccount(ctx,v.to_account_id,'destination'),c=cur(v.currency),amount=amt(v.amount),day=date(v.posting_date);
  if(day>cairoToday(ctx.now))return invalid('posting date cannot be in the future');
  return postJournal(ctx,{source_type:'account_transfer',source_id:v.transfer_id,posting_kind:'transfer',posting_date:day,currency:c,reversal_of:null,lines:[line(to.id,c,amount,0),line(from.id,c,0,amount)]});
}

/** M8: owner or admin. The gateway or bank keeps a fee out of a recorded payment: expense up, the payment's account down. One fee per payment. */
export async function recordGatewayFee(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);
  const v=fields(input,['payment_id','amount']);
  if(!isId(v.payment_id))return invalid('payment_id must be a ULID');
  const amount=amt(v.amount);
  const p=await ctx.db.prepare(`SELECT p.id,p.amount,p.currency,p.paid_at,COALESCE(p.account_id,'la_cash') AS account_id,
    EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=p.id) AS reversed
    FROM payments p WHERE p.id=?1 AND p.deleted_at IS NULL`).bind(v.payment_id).first<{id:string;amount:number;currency:Currency;paid_at:string;account_id:string;reversed:number}>();
  if(!p||p.reversed)return conflict('payment unavailable for a gateway fee');
  if(amount>p.amount)return invalid('fee cannot exceed the payment');
  const cat=await ctx.db.prepare("SELECT id FROM financial_category_history WHERE category_id='fc_gateway_fees' AND active=1 ORDER BY version DESC LIMIT 1").first<{id:string}>();
  if(!cat)return conflict('gateway fee category unavailable');
  await cashAccount(ctx,p.account_id,'payment');
  const feeAccount=await ctx.db.prepare('SELECT account_id FROM financial_category_history WHERE id=?1').bind(cat.id).first<{account_id:string}>();
  return postJournal(ctx,{source_type:'gateway_fee',source_id:p.id,posting_kind:'fee',posting_date:cairoToday(new Date(p.paid_at)),currency:p.currency,reversal_of:null,
    lines:[line(feeAccount!.account_id,p.currency,amount,0,cat.id),line(p.account_id,p.currency,0,amount)]});
}

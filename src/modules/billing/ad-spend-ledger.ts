// Phase G2. Bounded explicit backfill, same ledger machinery as Phase B, no event/network integration.
import { cairoToday } from '../../shared/time';
import type { Currency } from '../../contracts/types';
import type { Ctx } from './service';
import { fields,sourceId,code,date,ledgerAuth,ledgerReadAuth,guardActor } from './ledger-common';
import { conflict } from './validation';
import { enabledSource } from './correction-common';
import { deferralDay } from './ledger-deferral';
import { stageJournal } from './ledger-posting';
import { adSpendConflict,type AdSpendEntry } from './ad-spend';
import { requireAccountingReason,adEntryReason,visibleAccountingReason } from './accounting-reasons';
import { arabicMonthText } from '../../shared/arabic';
export const AD_SPEND_CATEGORY_KEY='finance.ad_spend_category_code';
const ENTRY='SELECT * FROM ad_spend_entries WHERE id=?1';
interface Receipt{id:string;journal_id:string;posting_date:string;category_version_id:string;reason_code:string|null}
const receipt=(db:D1Database,id:string)=>db.prepare('SELECT * FROM ad_spend_postings WHERE id=?1').bind(id).first<Receipt>();
async function mapping(ctx:Ctx){
  const raw=(await ctx.db.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(AD_SPEND_CATEGORY_KEY).first<{value_json:string}>())?.value_json??null;
  let key:unknown='ads';if(raw!==null){try{key=JSON.parse(raw);}catch{return conflict('invalid advertising category setting');}}
  if(typeof key!=='string'||!/^[a-z0-9_]{1,64}$/.test(key))return conflict('invalid advertising category setting');
  const category=await ctx.db.prepare("SELECT h.id AS version_id,h.account_id FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=?1 AND c.category_type='expense' AND a.account_type='expense' AND a.active=1 AND h.active=1 AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id)").bind(key).first<{version_id:string;account_id:string}>();
  const payable=await ctx.db.prepare("SELECT id FROM ledger_accounts WHERE code='expense_payable' AND account_type='liability' AND active=1").first<{id:string}>();
  if(!category||!payable)return conflict('advertising accounting mapping unavailable');
  ctx.tx.assert('SELECT 1 WHERE (SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL) IS ?2',[AD_SPEND_CATEGORY_KEY,raw], 'settings_changed');return {category,payable};
}
async function checkReceipt(ctx:Ctx,e:AdSpendEntry,r:Receipt){
  const issue=await ctx.db.prepare("SELECT 1 FROM ledger_ad_spend_issues WHERE source_id=?1 LIMIT 1").bind(e.id).first();
  if(issue||!await ctx.db.prepare("SELECT 1 FROM journal_entries WHERE id=?1 AND source_type='ad_spend' AND source_id=?2 AND status='posted'").bind(r.journal_id,e.id).first())return conflict('advertising posting does not reconcile');
  return {journal_id:r.journal_id,inserted:false};
}
// الشهر المقفول بالظبط (مش «أي شهر بعده مقفول»): رسالة المستخدم لازم تسمّي الشهر اللي فيه يوم الصرف.
async function lockedMonth(ctx:Ctx,day:string){return (await ctx.db.prepare('SELECT period FROM ledger_effective_period_locks WHERE period=?1').bind(day.slice(0,7)).first<{period:string}>())?.period??null;}
async function post(ctx:Ctx,id:string,reason:string|null,why?:{reason:string}){
  const actor=await ledgerAuth(ctx),e=await ctx.db.prepare(ENTRY).bind(id).first<AdSpendEntry>();
  if(!e||!Number.isSafeInteger(e.amount))return conflict('ad spend entry unavailable');
  const old=await receipt(ctx.db,id);
  if(old){if(reason!==null&&old.reason_code!==reason)return conflict('deferred spend replay differs');return checkReceipt(ctx,e,old);}
  if(reason!==null)requireAccountingReason('ad_defer',reason);
  if(e.amount===0){if(reason!==null)return conflict('zero spend needs no deferral');return {journal_id:null,inserted:false};}
  await enabledSource(ctx,'ad_spend');
  const locked=await lockedMonth(ctx,e.day);
  // الترحيل العادي في شهر مقفول: الرسالة بتسمّي الشهر من القفل نفسه، والمستخدم مش محتاج يحسبه من يوم الصرف.
  if(reason===null){if(locked!==null)return conflict(`شهر ${arabicMonthText(locked)} مقفول، فالمستند مش هيترحّل ترحيل عادي. استخدم «ترحيل مؤجل»: بيرحّل في أول شهر مفتوح وبيحفظ يوم الصرف الأصلي زي ما هو.`,'period_locked');}
  // التأجيل في شهر مفتوح: الإجراء الغلط لنفس الحالة — سبب صريح، مش «البيانات اتغيّرت».
  else if(locked===null)return conflict('شهر الصرف مفتوح، فالمستند بيترحّل ترحيل عادي. اضغط «ترحيل» بدل التأجيل.','invalid_state');
  const day=reason===null?e.day:await deferralDay(ctx,e.day);
  const {category,payable}=await mapping(ctx);guardActor(ctx,actor);
  ctx.tx.assert('SELECT 1 FROM ad_spend_entries WHERE id=?1 AND amount=?2 AND currency=?3 AND day=?4',[id,e.amount,e.currency,e.day], 'ad_spend_changed');
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ad_spend_postings WHERE id=?1)',[id], 'ad_spend_changed');
  const debit=Math.max(e.amount,0),credit=Math.max(-e.amount,0),cur=e.currency;
  const j=await stageJournal(ctx,{source_type:'ad_spend',source_id:id,posting_kind:'spend',posting_date:day,currency:cur,reversal_of:null,lines:[{account_id:category.account_id,category_version_id:category.version_id,currency:cur,debit,credit,reverses_line_id:null},{account_id:payable.id,category_version_id:null,currency:cur,debit:credit,credit:debit,reverses_line_id:null}]});
  ctx.tx.run('INSERT INTO ad_spend_postings(id,journal_id,posting_date,category_version_id,reason_code,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7)',[id,j.journal_id,day,category.version_id,reason,ctx.now.toISOString(),ctx.tx.actor],{entity:'ad_spend_postings',entityId:id,action:reason===null?'post':'defer',after:{journal_id:j.journal_id,spend_day:e.day,posting_date:day,category_version_id:category.version_id,reason_code:reason,amount:e.amount,currency:cur,backfill_reason:why?.reason??null}});
  try{await ctx.tx.commit();}catch(err){if(!adSpendConflict(err))throw err;const winner=await receipt(ctx.db,id);if(winner){await ledgerAuth(ctx);if(winner.posting_date!==day||winner.reason_code!==reason)return conflict('ad spend posting changed','record_changed');return checkReceipt(ctx,e,winner);}return conflict('ad spend posting changed','record_changed');}
  return {journal_id:j.journal_id,inserted:true};
}
export async function backfillAdSpend(ctx:Ctx,input:unknown,why?:{reason:string}){return post(ctx,sourceId(input),null,why);}
export async function postDeferredAdSpend(ctx:Ctx,input:unknown){const v=fields(input,['entry_id','reason_code']);return post(ctx,sourceId(v.entry_id),code(v.reason_code));}
interface ReadEntry extends Omit<AdSpendEntry,'idempotency_key_hash'>{journal_id:string|null;posting_date:string|null;posting_reason:string|null;ledger_amount:number;posted_count:number}
function safeAdd(a:number,b:number){const n=a+b;if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||!Number.isSafeInteger(n))return conflict('ad spend total exceeds safe integer');return n;}
/** One account, one calendar day, optionally one campaign; no cross-currency arithmetic.
 * Ledger amount includes deferred postings by original spend day; posting_date remains visible for GL reports.
 */
export async function readAdSpendDay(ctx:Ctx,input:unknown){
  await ledgerReadAuth(ctx);const v=fields(input,['account_id','day','campaign_key']),id=sourceId(v.account_id);
  const day=date(v.day);
  const campaign=v.campaign_key;if(campaign!==null&&(typeof campaign!=='string'||!/^[a-zA-Z0-9_:-]{1,128}$/.test(campaign)))return conflict('invalid campaign reference');
  const a=await ctx.db.prepare('SELECT id,currency,sync_start_date,active FROM ad_spend_account_state WHERE id=?1').bind(id).first<{id:string;currency:Currency;sync_start_date:string|null;active:number}>();
  if(!a)return conflict('ad account unavailable');
  const entries=(await ctx.db.prepare(`SELECT e.id,e.account_id,e.account_version,e.day,e.campaign_key,e.currency,e.amount,e.kind,e.source,e.reason_code,e.observation_id,e.observed_at,e.created_by,
    p.journal_id,p.posting_date,p.reason_code AS posting_reason,
    COALESCE((SELECT SUM(l.debit-l.credit) FROM journal_entries j JOIN journal_lines l ON l.entry_id=j.id JOIN ledger_accounts a ON a.id=l.account_id WHERE j.source_type='ad_spend' AND j.source_id=e.id AND j.status='posted' AND a.account_type='expense'),0) AS ledger_amount,
    (SELECT COUNT(*) FROM journal_entries j WHERE j.source_type='ad_spend' AND j.source_id=e.id AND j.status='posted') AS posted_count
    FROM ad_spend_entries e LEFT JOIN ad_spend_postings p ON p.id=e.id WHERE e.account_id=?1 AND e.day=?2 AND (?3 IS NULL OR e.campaign_key=?3) ORDER BY e.campaign_key,e.created_at,e.id LIMIT 501`).bind(id,day,campaign).all<ReadEntry>()).results;
  if(entries.length>500)return conflict('spend drill-down requires a narrower selection');
  const apiExpected=a.active===1&&a.sync_start_date!==null&&day>=a.sync_start_date&&day<=cairoToday(ctx.now);
  const observations=(await ctx.db.prepare(`SELECT o.id,o.campaign_key,o.amount,o.observed_at FROM ad_spend_observations o
    WHERE o.account_id=?1 AND o.day=?2 AND (?3 IS NULL OR o.campaign_key=?3)
    AND NOT EXISTS(SELECT 1 FROM ad_spend_observations x WHERE x.account_id=o.account_id AND x.day=o.day AND x.campaign_key=o.campaign_key AND x.observed_at>o.observed_at)
    ORDER BY o.campaign_key LIMIT 501`).bind(id,day,campaign).all<{id:string;campaign_key:string;amount:number;observed_at:string}>()).results;
  if(observations.length>500)return conflict('spend drill-down requires a narrower selection');
  interface Group{campaign_key:string;platform_total:number|null;api_entry_total:number;manual_total:number;manual_adjustment_count:number;spend_total:number;ledger_total:number;latest_observation:{id:string;amount:number;observed_at:string}|null;entries:ReadEntry[]}
  const groups=new Map<string,Group>();
  function group(key:string){let g=groups.get(key);if(!g){g={campaign_key:key,platform_total:null,api_entry_total:0,manual_total:0,manual_adjustment_count:0,spend_total:0,ledger_total:0,latest_observation:null,entries:[]};groups.set(key,g);}return g;}
  let platform=0,apiTotal=0,manual=0,spend=0,ledger=0,pending=0;
  for(const o of observations){const g=group(o.campaign_key);g.platform_total=safeAdd(0,o.amount);g.latest_observation={id:o.id,amount:o.amount,observed_at:o.observed_at};platform=safeAdd(platform,o.amount);}
  for(const e of entries){
    const g=group(e.campaign_key);
    if(e.source==='api'){g.api_entry_total=safeAdd(g.api_entry_total,e.amount);apiTotal=safeAdd(apiTotal,e.amount);}else{g.manual_total=safeAdd(g.manual_total,e.amount);manual=safeAdd(manual,e.amount);if(e.kind==='adjustment')g.manual_adjustment_count++;}
    g.spend_total=safeAdd(g.spend_total,e.amount);g.ledger_total=safeAdd(g.ledger_total,e.ledger_amount);g.entries.push({...e,reason_code:adEntryReason(e.kind,e.source,e.reason_code),posting_reason:visibleAccountingReason('ad_defer',e.posting_reason)});
    spend=safeAdd(spend,e.amount);ledger=safeAdd(ledger,e.ledger_amount);if(e.amount!==e.ledger_amount||(e.amount!==0&&!e.journal_id)||e.posted_count!==(e.amount===0?0:1))pending++;
  }
  const hasApi=observations.length>0,expected=safeAdd(platform,manual);
  return {account_id:id,day,currency:a.currency,campaign_key:campaign,api_expected:apiExpected,missing_api_day:apiExpected&&!hasApi,manual_on_api_day:hasApi&&[...groups.values()].some(g=>g.platform_total!==null&&g.manual_adjustment_count>0),platform_total:hasApi?platform:null,api_entry_total:apiTotal,platform_entry_difference:safeAdd(platform,-apiTotal),manual_total:manual,spend_total:spend,ledger_total:ledger,unposted_difference:safeAdd(expected,-ledger),pending_entries:pending,campaigns:[...groups.values()].sort((a,b)=>a.campaign_key<b.campaign_key?-1:a.campaign_key>b.campaign_key?1:0)};
}

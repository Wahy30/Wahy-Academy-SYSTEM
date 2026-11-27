import { ApiError } from '../../contracts/api';
import { addDays,CAIRO_TZ,zonedToUtc } from '../../shared/time';
export const acquisitionStatus='modelled, not D1, definitions unconfirmed by the owner (proposal by the engineer and ChatGPT)' as const;
const cap=500,tooLarge=()=>new ApiError('conflict','النتيجة كبيرة، اختار فترة أضيق');
type Account='usd'|'egp'|null;
type Currency='USD'|'EGP'|null;
type Activity={level:'daily'|'campaign'|'total';day:string|null;ad_account:Account;campaign_id:string|null;currency:Currency;spend:number|null;conversations:number|null;leads:number|null;attended_trials:number;new_paying_families:number;attending_families:number;converted_attending_families:number};
type Cohort={month:string;currency:Exclude<Currency,null>;family_count:number;net_paid_minor:number};
const midnight=(day:string)=>zonedToUtc(day,'00:00',CAIRO_TZ).toISOString();
// decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
// D-CAC-2/3: payments contain recorded receipts, not pending payment requests. Resolve merged descendants to one current family;
// first paid_at across currencies, then id as a deterministic tie-break. First touch only; incomplete account/campaign stays explicit.
const BASE = "WITH RECURSIVE family_roots(id,family_id) AS (SELECT id,id FROM families WHERE merged_into_id IS NULL UNION SELECT f.id,r.family_id FROM families f JOIN family_roots r ON f.merged_into_id=r.id), " +
"payment_rank AS (SELECT m.family_id,p.paid_at,p.currency,ROW_NUMBER() OVER (PARTITION BY m.family_id ORDER BY p.paid_at,p.id) AS rn FROM payments p JOIN family_roots m ON m.id=p.family_id WHERE p.kind='payment' AND p.deleted_at IS NULL AND p.paid_at<=?2 AND p.created_at<=?2), " +
"first_payments AS (SELECT family_id,paid_at,currency FROM payment_rank WHERE rn=1), " +
"touch_rank AS (SELECT m.family_id,a.ad_account,NULLIF(a.campaign_id,'') AS campaign_id,ROW_NUMBER() OVER (PARTITION BY m.family_id ORDER BY a.clicked_at,a.id) AS rn FROM ads_attribution a JOIN family_roots m ON m.id=a.family_id WHERE a.touch='first' AND a.deleted_at IS NULL), " +
"first_touch AS (SELECT family_id,ad_account,campaign_id FROM touch_rank WHERE rn=1), ";
// decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
// D-CAC-1/4/5: union independent facts rather than joining spend to many trials/payments. Cairo day windows include DST.
// Count actual attended trials, first receipts in their payment currency, and unique attendee families first paying
// after an attended trial before the report's exclusive end (not a ratio of unrelated period counts).
const ACTIVITY=BASE+`days AS (SELECT json_extract(value,'$.day') AS day,json_extract(value,'$.start') AS start_at,json_extract(value,'$.end') AS end_at FROM json_each(?1)),
facts AS (
 SELECT d.day,s.account AS ad_account,NULLIF(s.campaign_id,'') AS campaign_id,s.currency,s.spend,s.conversations,s.leads,0 AS attended,0 AS paying,NULL AS attendee,NULL AS converted
 FROM ad_spend_daily s JOIN days d ON d.day=s.date WHERE s.deleted_at IS NULL
 UNION ALL
 SELECT d.day,a.ad_account,a.campaign_id,CASE a.ad_account WHEN 'usd' THEN 'USD' WHEN 'egp' THEN 'EGP' ELSE NULL END,NULL,NULL,NULL,1,0,m.family_id,
 CASE WHEN p.paid_at>=t.starts_at AND p.paid_at<?3 AND (a.ad_account IS NULL OR p.currency=UPPER(a.ad_account)) THEN m.family_id ELSE NULL END
 FROM trials t JOIN days d ON t.starts_at>=d.start_at AND t.starts_at<d.end_at JOIN family_roots m ON m.id=t.family_id
 LEFT JOIN first_touch a ON a.family_id=m.family_id LEFT JOIN first_payments p ON p.family_id=m.family_id
 WHERE t.status='attended' AND t.deleted_at IS NULL AND t.starts_at<=?2
 UNION ALL
 SELECT d.day,a.ad_account,a.campaign_id,p.currency,NULL,NULL,NULL,0,1,NULL,NULL FROM first_payments p
 JOIN days d ON p.paid_at>=d.start_at AND p.paid_at<d.end_at LEFT JOIN first_touch a ON a.family_id=p.family_id
), levels(level) AS (VALUES('daily'),('campaign'),('total')),
expanded AS (SELECT level,CASE WHEN level='daily' THEN day END AS day,ad_account,CASE WHEN level<>'total' THEN campaign_id END AS campaign_id,currency,spend,conversations,leads,attended,paying,attendee,converted FROM facts CROSS JOIN levels)
SELECT level,day,ad_account,campaign_id,currency,SUM(spend) AS spend,SUM(conversations) AS conversations,SUM(leads) AS leads,
 SUM(attended) AS attended_trials,SUM(paying) AS new_paying_families,COUNT(DISTINCT attendee) AS attending_families,COUNT(DISTINCT converted) AS converted_attending_families
FROM expanded GROUP BY level,day,ad_account,campaign_id,currency ORDER BY level,day,ad_account,campaign_id,currency LIMIT 501`;
// decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
// D-CAC-6: observed full acquisition-month cohorts, per family/currency, to the report's as_of instant.
// Subtract recorded legacy refund-kind rows, linked refunds, and actual applications of credit-note-origin credit only.
// Unapplied notes, unpaid invoices and credit transfers originating from payment reversals are not deductions.
// TODO(owner): how sealed cash corrections affect first-payment date/LTV and whether legacy refunds ever duplicate linked refunds.
const LTV=BASE+`months AS (SELECT json_extract(value,'$.month') AS month,json_extract(value,'$.start') AS start_at,json_extract(value,'$.end') AS end_at FROM json_each(?1)),
cohort_families AS (SELECT p.family_id,m.month FROM first_payments p JOIN months m ON p.paid_at>=m.start_at AND p.paid_at<m.end_at),
flows AS (
 SELECT c.month,c.family_id,p.currency,CASE WHEN p.kind='payment' THEN p.amount ELSE -p.amount END AS net
 FROM payments p JOIN family_roots m ON m.id=p.family_id JOIN cohort_families c ON c.family_id=m.family_id
 WHERE p.deleted_at IS NULL AND p.paid_at<=?2 AND p.created_at<=?2
 UNION ALL
 SELECT c.month,c.family_id,r.currency,-r.amount FROM refunds r JOIN payments p ON p.id=r.payment_id AND p.currency=r.currency
 JOIN family_roots m ON m.id=p.family_id JOIN cohort_families c ON c.family_id=m.family_id
 WHERE p.kind='payment' AND p.deleted_at IS NULL AND p.paid_at<=?2 AND p.created_at<=?2 AND r.created_at<=?2
 UNION ALL
 SELECT c.month,c.family_id,a.currency,-a.amount FROM credit_applications a JOIN credit_ledger o ON o.id=a.origin_id AND o.currency=a.currency AND o.source_type='credit_note' AND o.origin_id IS NULL
 JOIN invoices i ON i.id=a.invoice_id AND i.currency=a.currency JOIN family_roots m ON m.id=i.family_id JOIN cohort_families c ON c.family_id=m.family_id
 WHERE a.created_at<=?2
), family_net AS (SELECT month,family_id,currency,SUM(net) AS net FROM flows GROUP BY month,family_id,currency)
SELECT month,currency,COUNT(*) AS family_count,SUM(net) AS net_paid_minor FROM family_net GROUP BY month,currency ORDER BY month,currency LIMIT 501`;
// decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
// Null means unavailable; monetary averages round to an integer minor unit, cohort rate is a fraction.
function safe(n:number|null){if(n!==null&&!Number.isSafeInteger(n))throw new ApiError('conflict','المبلغ خارج النطاق');return n;}
const moneyRatio=(n:number|null,d:number)=>n===null||d===0?null:Math.round(n/d);
function view(r:Activity){
 const {level,day,...v}=r;
 for(const n of [v.spend,v.conversations,v.leads,v.attended_trials,v.new_paying_families,v.attending_families,v.converted_attending_families])safe(n);
 const matched=v.ad_account!==null&&v.currency===v.ad_account.toUpperCase();
 return {...(level==='daily'?{day}:{}),...v,attribution:level==='total'&&v.ad_account!==null?'account_total':v.ad_account===null&&v.campaign_id===null?'unattributed':v.ad_account===null?'unknown_account':v.campaign_id===null?'account_only':'campaign',
  cost_per_attended_trial:matched?moneyRatio(v.spend,v.attended_trials):null,cac:matched?moneyRatio(v.spend,v.new_paying_families):null,
  attended_to_paying:v.attended_trials===0?null:v.converted_attending_families/v.attended_trials};
}
export async function acquisitionQuery(db:D1Database,from:string,to:string,now:Date){
 const days:{day:string;start:string;end:string}[]=[],months=new Map<string,{month:string;start:string;end:string}>();
 for(let day=from;day<to;day=addDays(day,1)){
  const end=addDays(day,1);days.push({day,start:midnight(day),end:midnight(end)});
  const month=day.slice(0,7);
  if(!months.has(month)){
   const [y,m]=month.split('-').map(Number);
   const next=m===12?String(y!+1).padStart(4,'0')+'-01-01':month.slice(0,5)+String(m!+1).padStart(2,'0')+'-01';
   // Years outside the supported four-digit calendar cannot contain an observed receipt.
   if(next.length===10)months.set(month,{month,start:midnight(month+'-01'),end:midnight(next)});
  }
 }
 const as_of=now.toISOString();
 let activity:Activity[],cohorts:Cohort[];
 try{
  const result=await db.batch<Activity|Cohort>([db.prepare(ACTIVITY).bind(JSON.stringify(days),as_of,midnight(to)),db.prepare(LTV).bind(JSON.stringify([...months.values()]),as_of)]);
  activity=result[0]!.results as Activity[];cohorts=result[1]!.results as Cohort[];
 }catch(e){if(/integer overflow/i.test(String(e)))throw new ApiError('conflict','المبلغ خارج النطاق');throw e;}
 // Cap the combined returned rows, not the raw source transactions. Never truncate an aggregate.
 if(activity.length+cohorts.length>cap)throw tooLarge();
 return {status:acquisitionStatus,timezone:CAIRO_TZ,from,to,to_exclusive:true,as_of,unavailable_label:'غير متاح',money_unit:'minor_units',rounding:'nearest_minor_unit',
  cohort_basis:'attended trials within selection; first receipt after attendance and before exclusive end; numerator distinct families; matching account currency when known',
  ltv_basis:'full acquisition months intersecting selection; recorded payments minus refunds minus applied credit-note credit; observed to date; family count per currency with monetary flows',
  daily:activity.filter(r=>r.level==='daily').map(view),campaigns:activity.filter(r=>r.level==='campaign').map(view),totals:activity.filter(r=>r.level==='total').map(view),
  ltv_cohorts:cohorts.map(r=>({...r,net_paid_minor:safe(r.net_paid_minor),family_count:safe(r.family_count),ltv:moneyRatio(r.net_paid_minor,r.family_count),small_sample:r.family_count<20}))};
}

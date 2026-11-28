import { ApiError } from '../../contracts/api';
import { addDays,CAIRO_TZ,zonedToUtc } from '../../shared/time';
import { monthSealStatement,sealState,type MonthSealFacts } from './spend-seal';
export const acquisitionStatus='modelled, not D1, definitions unconfirmed by the owner (proposed by engineer, ChatGPT and Gemini; owners have NOT seen it)' as const;
const cap=500,tooLarge=()=>new ApiError('conflict','النتيجة كبيرة، اختار فترة أضيق');
type Account='usd'|'egp'|null;
type Currency='USD'|'EGP'|null;
type Activity={level:'daily'|'campaign'|'total'|'trial_total';day:string|null;ad_account:Account;campaign_id:string|null;currency:Currency;spend:number|null;conversations:number|null;leads:number|null;observed_days:number;scheduled_attempts:number;attended:number;no_show:number;cancelled:number;rescheduled:number;booked_unresolved:number;report_submitted:number;offer_sent:number;family_count:number;small_cells:number};
const midnight=(day:string)=>zonedToUtc(day,'00:00',CAIRO_TZ).toISOString();
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// DTO §3/§5: canonical families for disclosure, distinct attempts for trial counts. First touch is internal only.
// assumption, unconfirmed: Mustafa's "الترجمات" probably means attended trials.
// CLAUDE.md:17,324 and TASKS.md:161: converted means first confirmed payment over all history, never active.
// DD-O1/O2 defer the qualifying receipt/merge/refund policy; Phase 1 makes no payment reads.
const BASE = "WITH RECURSIVE family_roots(id,family_id) AS (SELECT id,id FROM families WHERE merged_into_id IS NULL UNION SELECT f.id,r.family_id FROM families f JOIN family_roots r ON f.merged_into_id=r.id), " +
"touch_rank AS (SELECT m.family_id,a.ad_account,NULLIF(a.campaign_id,'') AS campaign_id,ROW_NUMBER() OVER (PARTITION BY m.family_id ORDER BY a.clicked_at,a.id) AS rn FROM ads_attribution a JOIN family_roots m ON m.id=a.family_id WHERE a.touch='first' AND a.deleted_at IS NULL), " +
"first_touch AS (SELECT family_id,ad_account,campaign_id FROM touch_rank WHERE rn=1), ";
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// D01/D02/D06/D07: independent facts, not a spend-to-trial fanout. Keep campaign/account/day aggregates internal until a dimension contract is approved.
const statuses=['attended','no_show','cancelled','rescheduled','booked'] as const;
const checks=[...statuses.map(s=>"status='"+s+"'"),'reported=1','offered=1',"status IN ('attended','no_show')"];
const smallCells=checks.map(c=>"COUNT(DISTINCT CASE WHEN "+c+" THEN family_id END) BETWEEN 1 AND 19 OR COUNT(DISTINCT CASE WHEN NOT ("+c+") THEN family_id END) BETWEEN 1 AND 19").join(' OR ');
const ACTIVITY=BASE+`days AS (SELECT json_extract(value,'$.day') AS day,json_extract(value,'$.start') AS start_at,json_extract(value,'$.end') AS end_at FROM json_each(?1)),
facts AS (
 SELECT d.day,s.account AS ad_account,NULLIF(s.campaign_id,'') AS campaign_id,s.currency,s.spend,s.conversations,s.leads,NULL AS status,NULL AS family_id,NULL AS reported,NULL AS offered
 FROM ad_spend_daily s JOIN days d ON d.day=s.date WHERE s.deleted_at IS NULL
 UNION ALL
 SELECT d.day,a.ad_account,a.campaign_id,CASE a.ad_account WHEN 'usd' THEN 'USD' WHEN 'egp' THEN 'EGP' ELSE NULL END,NULL,NULL,NULL,t.status,m.family_id,
 CASE WHEN t.report_submitted_at<=?2 THEN 1 ELSE 0 END,CASE WHEN t.offer_sent_at<=?2 THEN 1 ELSE 0 END
 FROM trials t JOIN days d ON t.starts_at>=d.start_at AND t.starts_at<d.end_at JOIN family_roots m ON m.id=t.family_id
 LEFT JOIN first_touch a ON a.family_id=m.family_id WHERE t.deleted_at IS NULL AND t.created_at<=?2
), levels(level) AS (VALUES('daily'),('campaign'),('total'),('trial_total')),
expanded AS (
 SELECT level,CASE WHEN level='daily' THEN day END AS day,CASE WHEN level<>'trial_total' THEN ad_account END AS ad_account,
 CASE WHEN level IN ('daily','campaign') THEN campaign_id END AS campaign_id,CASE WHEN level<>'trial_total' THEN currency END AS currency,
 spend,conversations,leads,status,family_id,reported,offered,day AS fact_day
 FROM facts CROSS JOIN levels WHERE level<>'trial_total' OR status IS NOT NULL
)
SELECT level,day,ad_account,campaign_id,currency,SUM(spend) AS spend,SUM(conversations) AS conversations,SUM(leads) AS leads,
 COUNT(DISTINCT CASE WHEN spend IS NOT NULL THEN fact_day END) AS observed_days,COUNT(status) AS scheduled_attempts,
 COUNT(CASE WHEN status='attended' THEN 1 END) AS attended,COUNT(CASE WHEN status='no_show' THEN 1 END) AS no_show,
 COUNT(CASE WHEN status='cancelled' THEN 1 END) AS cancelled,COUNT(CASE WHEN status='rescheduled' THEN 1 END) AS rescheduled,
 COUNT(CASE WHEN status='booked' THEN 1 END) AS booked_unresolved,COUNT(CASE WHEN reported=1 THEN 1 END) AS report_submitted,COUNT(CASE WHEN offered=1 THEN 1 END) AS offer_sent,
 COUNT(DISTINCT family_id) AS family_count,CASE WHEN ${smallCells} THEN 1 ELSE 0 END AS small_cells
FROM expanded GROUP BY level,day,ad_account,campaign_id,currency ORDER BY level,day,ad_account,campaign_id,currency LIMIT 501`;
// Recheck stored hierarchy using the same ancestor-overlap rule as meta/queries.ts and migration 0021.
const BAD_SPEND="SELECT 1 FROM ad_spend_daily s WHERE s.deleted_at IS NULL AND s.date>=?1 AND s.date<?2 AND (s.currency<>UPPER(s.account) OR EXISTS(SELECT 1 FROM ad_spend_daily x WHERE x.date=s.date AND x.account=s.account AND x.deleted_at IS NULL AND x.id<>s.id AND (x.campaign_id='' OR s.campaign_id='' OR x.campaign_id=s.campaign_id) AND (x.adset_id='' OR s.adset_id='' OR x.adset_id=s.adset_id) AND (x.ad_id='' OR s.ad_id='' OR x.ad_id=s.ad_id))) LIMIT 1";
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// D01/D02: exact half-up minor-unit division; no FX. Zero denominator or missing facts stay null.
function safe(n:number|null){if(n!==null&&(!Number.isSafeInteger(n)||n<0))throw new ApiError('conflict','المبلغ خارج النطاق');return n;}
export function moneyRatio(n:number|null,d:number){safe(n);safe(d);return n===null||d===0?null:Number((2n*BigInt(n)+BigInt(d))/(2n*BigInt(d)));}
export function resolvedRates(attended:number,no_show:number){
 safe(attended);safe(no_show);const resolved_attempts=attended+no_show;safe(resolved_attempts);
 return {resolved_attempts,no_show_percent:resolved_attempts?100*no_show/resolved_attempts:null,attendance_percent:resolved_attempts?100*attended/resolved_attempts:null};
}
async function readActivitySnapshot(db:D1Database,from:string,to:string,now:Date,month?:string){
 const days:{day:string;start:string;end:string}[]=[];
 for(let day=from;day<to;day=addDays(day,1)){const end=addDays(day,1);days.push({day,start:midnight(day),end:midnight(end)});}
 let activity:Activity[],seals:MonthSealFacts[]=[];
 try{
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Seal checks and activity share the same D1 snapshot; a concurrent import cannot split them.
  const result=await db.batch<Activity|MonthSealFacts>([db.prepare(ACTIVITY).bind(JSON.stringify(days),now.toISOString()),db.prepare(BAD_SPEND).bind(from,to),...(month?(['usd','egp'] as const).map(a=>monthSealStatement(db,a,month)):[])]);
  if(result[1]!.results.length)throw new ApiError('conflict','مصدر الإنفاق غير صالح');
  activity=result[0]!.results as Activity[];
  if(month)seals=result.slice(2).map(r=>r.results[0] as MonthSealFacts);
 }catch(e){if(/integer overflow/i.test(String(e)))throw new ApiError('conflict','المبلغ خارج النطاق');throw e;}
 if(activity.length>cap)throw tooLarge();
 for(const r of activity)for(const n of [r.spend,r.conversations,r.leads,r.observed_days,r.scheduled_attempts,r.attended,r.no_show,r.cancelled,r.rescheduled,r.booked_unresolved,r.report_submitted,r.offer_sent,r.family_count,r.small_cells])safe(n);
 return {activity,seals};
}
export async function readActivity(db:D1Database,from:string,to:string,now:Date):Promise<Activity[]>{return (await readActivitySnapshot(db,from,to,now)).activity;}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// DTO §§1–3,5: absence of trusted partition-completeness or acquisition-cohort evidence is not zero.
// DD-O7: no public campaign/day slices or arbitrary cohort counts; use only completed Cairo months for observed trial totals.
// No final attendance rate without completeness evidence; counts describe current stored attempts, not historical as-of replay.
export async function acquisitionQuery(db:D1Database,from:string,to:string,now:Date){
 const period={from,to,timezone:CAIRO_TZ},as_of=now.toISOString();
 const fullMonth=from.endsWith('-01')&&to.endsWith('-01')&&addDays(to,-1).slice(0,7)===from.slice(0,7)&&midnight(to)<=as_of;
 const {activity,seals}=await readActivitySnapshot(db,from,to,now,fullMonth?from.slice(0,7):undefined);
 const common=(metric_key:string,currency:Currency,n_unit:string,source:string,n:number|null,reason_code:string|null)=>({metric_key,period,as_of,currency,n,n_unit,small_sample:n===null?null:n<20,availability:reason_code?'unavailable':'available',reason_code,source});
 // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
 // Simplified month seal supersedes alignment:7's unconditional null for completed months only.
 const metaRows=(['USD','EGP'] as const).flatMap((currency,i)=>{
  const r=activity.find(v=>v.level==='total'&&v.ad_account===currency.toLowerCase()&&v.currency===currency);
  const state=fullMonth?sealState(seals[i]!):null,ready=state==='sealed_current';
  const blocked=state==='unsealed'||state==='sealed_stale'?state:r?.spend===null||!r?'missing_source':'incomplete_period';
  const spend=ready?seals[i]!.spend_total_minor:null,conversations=ready?r?.conversations??null:null,leads=ready?r?.leads??null:null;
  const reason=(n:number|null)=>!ready?blocked:n===null?'missing_source':n===0?'zero_denominator':null;
  const base={spend_minor:spend,spend_basis:'reported_spend',observed_days:r?.observed_days||null};
  return [{...common('meta_cost_per_conversation',currency,'meta_conversation','meta_daily',reason(conversations)?null:conversations,reason(conversations)),...base,conversations,cost_per_conversation_minor:conversations===null?null:moneyRatio(spend,conversations)},
   {...common('meta_cost_per_lead',currency,'meta_lead','meta_daily',reason(leads)?null:leads,reason(leads)),...base,leads,cost_per_lead_minor:leads===null?null:moneyRatio(spend,leads)}];
 });
 const t=activity.find(r=>r.level==='trial_total'),privacy=!fullMonth||!t||t.family_count<20||t.small_cells!==0;
 const reason=privacy?'privacy_suppressed':null;
 const outcomes={...common('trial_outcomes',null,'trial_attempt','trials',reason?null:t!.scheduled_attempts,reason),
  scheduled_attempts:reason?null:t!.scheduled_attempts,attended:reason?null:t!.attended,no_show:reason?null:t!.no_show,cancelled:reason?null:t!.cancelled,rescheduled:reason?null:t!.rescheduled,booked_unresolved:reason?null:t!.booked_unresolved,report_submitted:reason?null:t!.report_submitted,offer_sent:reason?null:t!.offer_sent};
 const rates=t?resolvedRates(t.attended,t.no_show):null,resolved=rates?.resolved_attempts??0;
 const rateReason=privacy?'privacy_suppressed':resolved===0?'zero_denominator':'incomplete_period';
 const noShow={...common('trial_no_show_rate',null,'trial_attempt','trials',null,rateReason),attended:privacy?null:t!.attended,no_show:privacy?null:t!.no_show,resolved_attempts:privacy?null:resolved,no_show_percent:null,attendance_percent:null};
 const coverage={...common('attribution_coverage',null,'family','attribution_acquisition',null,fullMonth?'insufficient_history':'privacy_suppressed'),eligible_families:null,matched_first_touch_families:null,organic_families:null,referral_families:null,manual_families:null,ambiguous_families:null,unknown_families:null,coverage_percent:null};
 // Separate readiness metadata, not new Phase 1 metric rows. DD-02: cost per attended trial is Phase 2.
 const blocked=(metric_key:string,owner_decisions:string[])=>({metric_key,availability:'unavailable',reason_code:'owner_decision_required',owner_decisions,value:null});
 const deferred=[blocked('converted',['DD-O1','DD-O2']),blocked('cost_per_attended_trial',['DD-O2','DD-O3']),blocked('cpa',['DD-O1','DD-O2','DD-O3']),blocked('cac',['DD-O1','DD-O2','DD-O3','DD-O4']),blocked('roas',['DD-O1','DD-O2','DD-O3']),blocked('ltv_realized',['DD-O1','DD-O4','DD-O5','DD-O6']),blocked('ltv_predicted',['DD-O1','DD-O4','DD-O5']),blocked('payback',['DD-O1','DD-O2','DD-O3','DD-O4','DD-O5']),blocked('roi',['DD-O1','DD-O2','DD-O3','DD-O4']),blocked('ltv_cac',['DD-O1','DD-O2','DD-O3','DD-O4','DD-O5'])];
 return {status:acquisitionStatus,period,as_of,metrics:[...metaRows,outcomes,noShow,coverage],deferred};
}

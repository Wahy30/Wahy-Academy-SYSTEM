// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// T10-06: read-only composition of existing operational reports.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { effectiveScope } from '../../contracts/effective-grants';
import { CAIRO_TZ, cairoToday, addDays } from '../../shared/time';
import { getUserRef } from '../core/queries';
import { hoursReport, HoursReportLimitError } from '../subscriptions/queries';
import { funnel, hoursView, stopReasonsView, requireAll, monthParam, type Ctx } from './service';

type Params = Record<string,string[]|undefined>;
type Period = {from:string;to:string};
type Funnel = Awaited<ReturnType<typeof funnel>>;
type Hours = Awaited<ReturnType<typeof hoursReport>>;
const HOURS_SOURCE_LIMIT = 1000;
const STATUS = 'proposed by engineer, ChatGPT and Gemini; owners have NOT seen it' as const;
const META = {source:'system',timezone:CAIRO_TZ,to_exclusive:true,status:STATUS} as const;

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Completed Cairo calendar periods, never fixed elapsed-hour durations.
export function weeklyPeriod(now:Date):Period {
  const to=cairoToday(now);
  return {from:addDays(to,-7),to};
}
function boundsForMonth(month:string):Period {
  const from=month+'-01',to=addDays(from,32).slice(0,7)+'-01';
  return {from,to};
}
export function monthlyPeriod(now:Date):Period {
  const current=cairoToday(now).slice(0,7)+'-01';
  return boundsForMonth(addDays(current,-1).slice(0,7));
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Existing Q22 grants retained. No global fallback for team/own or service callers.
async function authorize(ctx:Ctx) {
  requireAll(ctx.auth);
  const p=ctx.auth.principal;
  if(p.kind!=='user'||!['owner','admin','marketing'].includes(p.role)||effectiveScope(p,'reports.read')!=='all')
    throw new ApiError('forbidden', REASON_TEXT.report_role_unavailable, 'report_role_unavailable');
  const user=await getUserRef(ctx.db,p.userId);
  if(!user?.active||user.role!==p.role)throw new ApiError('forbidden', REASON_TEXT.report_role_unavailable, 'report_role_unavailable');
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Observed event flow, not matched-cohort probability or certified first-payment conversion.
export function observedRatio(numerator:number|null,denominator:number|null) {
  return {numerator,denominator,percent:numerator===null||denominator===null||denominator===0?null:Math.round(numerator/denominator*10000)/100,
    small_sample:denominator===null?null:denominator<20};
}
function flowRatios(f:Funnel) {
  const entered=f.entered,converted=f.converted;
  return {
    basis:'observed_stage_event_flow' as const,
    converted_per_attended:observedRatio(converted,entered===null?null:entered.trial_attended??0),
    converted_per_new_conversation_stage:observedRatio(converted,entered===null?null:entered.new_conversation??0),
    note:'Period stage-event ratios only. Initial cards without stage transitions may be absent. Renewals may count in converted. Not matched-cohort or first-payment-only conversion; ratios can exceed 100%.',
  };
}
async function readFunnel(ctx:Ctx,period:Period) {
  const f=await funnel(ctx,{from:[period.from],to:[period.to]});
  return {funnel:f,event_flow_ratios:flowRatios(f)};
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Bounded compatibility read. No fallback to incomplete or truncated totals.
async function readHours(db:D1Database,month:string):Promise<Hours|null> {
  try{return await hoursReport(db,month,HOURS_SOURCE_LIMIT);}
  catch(error){if(error instanceof HoursReportLimitError)return null;throw error;}
}
function monthlyHoursView(h:Hours|null) {
  if(h===null)return null;
  const base=hoursView(h);
  return {...base,changes_count:h.changes_count,samples:{...base.samples,changes:{count:h.changes_count,small_sample:h.changes_count<20}}};
}

export async function weeklyReport(ctx:Ctx,q:Params,now=new Date()) {
  await authorize(ctx);
  if(Object.keys(q).length!==0)throw new ApiError('validation', REASON_TEXT.query_invalid, 'query_invalid');
  const period=weeklyPeriod(now);
  return {...META,report:'weekly' as const,as_of:now.toISOString(),period,...await readFunnel(ctx,period)};
}

export async function monthlyReport(ctx:Ctx,q:Params,now=new Date()) {
  await authorize(ctx);
  const period=Object.keys(q).length===0?monthlyPeriod(now):boundsForMonth(monthParam(q));
  if(period.to>cairoToday(now))throw new ApiError('validation', REASON_TEXT.invalid_state, 'invalid_state');
  const month=period.from.slice(0,7),previous_month=addDays(period.from,-1).slice(0,7),previous_period=boundsForMonth(previous_month);
  const [currentFunnel,previousFunnel,currentHours,previousHours]=await Promise.all([
    readFunnel(ctx,period),readFunnel(ctx,previous_period),readHours(ctx.db,month),readHours(ctx.db,previous_month),
  ]);
  return {...META,report:'monthly' as const,as_of:now.toISOString(),month,previous_month,period,previous_period,
    current:{...currentFunnel,hours:monthlyHoursView(currentHours),hours_status:currentHours===null?'source_limit_exceeded':'available'},
    previous:{...previousFunnel,hours:monthlyHoursView(previousHours),hours_status:previousHours===null?'source_limit_exceeded':'available'},
    stop_reasons:currentHours===null||previousHours===null?null:stopReasonsView(month,previous_month,currentHours,previousHours),
    stop_reasons_status:currentHours===null||previousHours===null?'source_limit_exceeded':'available',
    hours_note:'Existing monthly contracted hours definition. Stopped hours include losses and reductions, not temporary pause movements. Erased hours are separate. Changes count closed changed rows, including equal-hour replacements.',
  };
}

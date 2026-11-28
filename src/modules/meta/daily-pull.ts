// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import type { DailyHook, HandlerCtx, JobRecord, JobBatchResult } from '../../contracts/module';
import type { MetaInsightsClient, MetaPullAccount } from '../../integrations/meta-insights';
import { cairoToday, isIsoDate } from '../../shared/time';
import { JOB_LEASE_MS } from '../../worker/jobs';
import { hasMetaBillingAccount, NO_META_BILLING_ACCOUNT } from '../billing/queries';
import { stageIngest } from './service';
import { normalize } from './validation';
export const META_PULL_JOB='meta.pullDailySpend';
// Phase 1 only supports the legacy USD daily account. EGP charged spend stays manual/CSV.
export interface MetaPullConfig { account:MetaPullAccount; client:MetaInsightsClient }
type DailyCtx=Parameters<DailyHook>[0];
type ScheduleStatus='not configured'|'queued'|'already queued'|'blocked: accounting cutover';
const configured=(ctx:HandlerCtx,c?:MetaPullConfig):c is MetaPullConfig=>ctx.env.APP_ENV==='local'&&c?.account==='usd'&&typeof c.client?.fetchDailySpend==='function';
const yesterday=(today:string)=>new Date(Date.parse(today+'T00:00:00Z')-86_400_000).toISOString().slice(0,10);
const JOB_KEY="SELECT 1 FROM jobs WHERE type='meta.pullDailySpend' AND json_valid(payload_json)=1 AND json_extract(payload_json,'$.account')=?1 AND json_extract(payload_json,'$.date')=?2";
export async function scheduleMetaPull(ctx:DailyCtx,config?:MetaPullConfig):Promise<ScheduleStatus>{
  if(!configured(ctx,config))return 'not configured';
  if(ctx.tx.actor!=='cron:daily')throw new Error('invalid meta pull scheduler');
  if(await hasMetaBillingAccount(ctx.env.DB,'USD'))return 'blocked: accounting cutover';
  const date=yesterday(ctx.today),args=[config.account,date];
  if(await ctx.env.DB.prepare(JOB_KEY).bind(...args).first())return 'already queued';
  ctx.tx.assert(NO_META_BILLING_ACCOUNT,['USD']);
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS('+JOB_KEY+')',args);
  ctx.tx.enqueueJob(META_PULL_JOB,{account:config.account,date});
  return 'queued';
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// No write or fetch without local fake config. Missing is persisted in existing job metadata, never in a financial row.
export async function runMetaPull(job:JobRecord,ctx:HandlerCtx,config?:MetaPullConfig):Promise<JobBatchResult>{
  if(!configured(ctx,config))return {cursor:'not configured',done:true,processed:0};
  if(ctx.tx.actor!=='job:'+META_PULL_JOB||job.type!==META_PULL_JOB||job.cursor!==null)throw new Error('invalid meta pull job');
  const p=job.payload as {account?:unknown;date?:unknown}|null;
  if(!p||p.account!==config.account||!isIsoDate(p.date)||p.date>=cairoToday(ctx.now))throw new Error('invalid meta pull day');
  if(await hasMetaBillingAccount(ctx.env.DB,'USD'))throw new Error('meta pull blocked: accounting cutover');
  ctx.tx.assert(NO_META_BILLING_ACCOUNT,['USD']);
  ctx.tx.assert("SELECT 1 FROM jobs WHERE id=?1 AND type=?2 AND status='running' AND locked_until=?3 AND cursor IS NULL",[job.id,META_PULL_JOB,new Date(ctx.now.getTime()+JOB_LEASE_MS).toISOString()]);
  let observed;
  try{observed=await config.client.fetchDailySpend(config.account,p.date);}catch{throw new Error('meta daily spend client failed');}
  if(observed===null)return {cursor:'missing',done:true,processed:0};
  // Existing validation requires all observed metrics; do not manufacture zeros for unprovided metrics.
  let row;
  try{row=normalize({date:p.date,account:config.account,spend:observed.amount_minor,currency:observed.currency,impressions:observed.impressions,conversations:observed.conversations,leads:observed.leads},1);}catch{throw new Error('invalid meta daily spend observation');}
  try{const result=await stageIngest({db:ctx.env.DB,tx:ctx.tx,now:ctx.now},[row]);return {cursor:'observed',done:true,processed:result.missing.length};}catch{throw new Error('meta daily spend conflicts with existing data');}
}

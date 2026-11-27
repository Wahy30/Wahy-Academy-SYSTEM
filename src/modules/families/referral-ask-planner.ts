// Internal read-only policy + explicitly local fake event runner. No registered cron, route, event handler or task writer.
import type { Env } from '../../worker/env';
import type { EventPayloads } from '../../contracts/events';
import type { HandlerTx,Tx } from '../../contracts/module';
import { ApiError } from '../../contracts/api';
import { cairoToday } from '../../shared/time';
import { configDefinition } from '../../config/registry';
import { readConfig } from '../../config/read';
import { CURRENT_PROGRESS_JOIN,LIVE_REPORT_FAMILY } from '../subscriptions/progress-report-queries';
import { FAMILY_AND_MERGED_SQL } from './queries';
import { readReferralSettings,REFERRAL_DEFAULTS,REFERRAL_SETTINGS,type ReferralSettings } from './referral-ask-settings';
import { CONSENT_GRANTED_SQL,CONSENT_NOT_DENIED_SQL,FAMILY_CONTACTABLE_SQL,ASK_COLS,type AskRow } from './referral-ask-queries';
import { stageReferralSuggestion } from './referral-ask-service';
import { id,forbidden } from './referral-ask-validation';

export type ReferralBillingStatus='clear'|'overdue'|'unknown';
export interface ReferralBillingRead {check(input:Readonly<{familyId:string;asOf:string;graceDays:number}>):Promise<ReferralBillingStatus>}
export class FakeReferralBillingAdapter implements ReferralBillingRead{
  private readonly states=new Map<string,ReferralBillingStatus>();
  set(familyId:string,status:ReferralBillingStatus){this.states.set(familyId,status);}
  async check(input:Readonly<{familyId:string;asOf:string;graceDays:number}>):Promise<ReferralBillingStatus>{return this.states.get(input.familyId)??'unknown';}
}
export async function billingStatus(adapter:ReferralBillingRead,familyId:string,now:Date,graceDays:number):Promise<ReferralBillingStatus>{
  try{const v=await adapter.check({familyId,asOf:now.toISOString(),graceDays});return v==='clear'||v==='overdue'?v:'unknown';}catch{return 'unknown';}
}
// Treat every referral ask as marketing until owner approves a narrower channel/purpose. Mixed +1/non-+1 and missing contact fail closed.
export const MARKETING_CONTACT_SQL="SELECT 1 WHERE EXISTS(SELECT 1 FROM family_contacts WHERE family_id=?1 AND deleted_at IS NULL AND phone_e164 IS NOT NULL AND phone_e164 NOT LIKE '+1%') AND NOT EXISTS(SELECT 1 FROM family_contacts WHERE family_id IN "+FAMILY_AND_MERGED_SQL+" AND deleted_at IS NULL AND (phone_e164 IS NULL OR phone_e164 LIKE '+1%'))";
const REPORT_WHERE=" WHERE r.id=?1 AND r.family_id=?2 AND r.deleted_at IS NULL AND v.deleted_at IS NULL AND s.deleted_at IS NULL AND c.deleted_at IS NULL AND "+LIVE_REPORT_FAMILY+" AND f.contact_opt_out=0 AND r.status='sent' AND r.reviewed_at IS NOT NULL AND r.reviewed_by IS NOT NULL AND r.submitted_at IS NOT NULL AND r.sent_by IS NOT NULL AND r.sent_to_parent_at IS NOT NULL AND r.reviewed_at>=r.submitted_at AND r.sent_to_parent_at>=r.reviewed_at AND r.sent_to_parent_at<=?4 AND s.status='active' AND s.start_date<=?3 AND (s.end_date IS NULL OR s.end_date>?3) AND ((v.rating BETWEEN ?5 AND 5) OR (?6=1 AND v.surah_completed=1))";
const CANDIDATE_SQL="SELECT r.id,r.family_id,r.current_version,r.revision,CASE WHEN ?6=1 AND v.surah_completed=1 THEN 'surah_completed' ELSE 'good_progress' END AS trigger_key"+CURRENT_PROGRESS_JOIN+REPORT_WHERE;
const REPORT_GUARD_SQL="SELECT 1"+CURRENT_PROGRESS_JOIN+REPORT_WHERE+" AND r.current_version=?7 AND r.revision=?8 AND (CASE WHEN ?6=1 AND v.surah_completed=1 THEN 'surah_completed' ELSE 'good_progress' END)=?9";
const COOLDOWN_SQL="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM referral_asks WHERE family_id IN "+FAMILY_AND_MERGED_SQL+" AND id<>?3 AND ((deleted_at IS NULL AND status IN ('suggested','asked')) OR created_at>?2 OR asked_at>?2))";
const REPORT_UNUSED_SQL='SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM referral_asks WHERE referral_trigger_ref_id=?1)';
interface Candidate{id:string;family_id:string;current_version:number;revision:number;trigger_key:'good_progress'|'surah_completed'}
interface Eligible {report:Candidate;args:readonly unknown[];cutoff:string;settings:ReferralSettings;graceDays:number}
type Check={eligible:true;value:Eligible}|{eligible:false;reason:'report'|'contact'|'consent'|'cooldown'|'billing'|'policy'};
export async function checkReferralEligibility(db:D1Database,now:Date,familyId:string,reportId:string,adapter:ReferralBillingRead,existingAskId='',requireGrant=false):Promise<Check>{
  if(!Number.isFinite(now.getTime()))return {eligible:false,reason:'policy'};
  const settings=await readReferralSettings(db),graceDays=await readConfig(db,'finance.overdue_grace_days');
  // False is a disabled pilot path, not authorization for an unsent report or unconsented contact.
  if(!settings.requireSent||(requireGrant&&!settings.requireConsent))return {eligible:false,reason:'policy'};
  const args=[id(reportId),id(familyId),cairoToday(now),now.toISOString(),settings.minRating,Number(settings.surahEnabled)] as const;
  const report=await db.prepare(CANDIDATE_SQL).bind(...args).first<Candidate>();
  if(!report)return {eligible:false,reason:'report'};
  if(!await db.prepare(MARKETING_CONTACT_SQL).bind(familyId).first())return {eligible:false,reason:'contact'};
  if(!await db.prepare(requireGrant?CONSENT_GRANTED_SQL:CONSENT_NOT_DENIED_SQL).bind(familyId).first())return {eligible:false,reason:'consent'};
  const cutoff=new Date(now.getTime()-settings.cooldownDays*86400000).toISOString();
  if(!await db.prepare(COOLDOWN_SQL).bind(familyId,cutoff,existingAskId).first())return {eligible:false,reason:'cooldown'};
  if(await billingStatus(adapter,familyId,now,graceDays)!=='clear')return {eligible:false,reason:'billing'};
  return {eligible:true,value:{report,args,cutoff,settings,graceDays}};
}
export function guardReferralEligibility(tx:HandlerTx,v:Eligible,existingAskId='',requireGrant=false){
  const r=v.report;
  tx.assert(REPORT_GUARD_SQL,[...v.args,r.current_version,r.revision,r.trigger_key]);
  tx.assert(FAMILY_CONTACTABLE_SQL,[r.family_id]);tx.assert(MARKETING_CONTACT_SQL,[r.family_id]);tx.assert(requireGrant?CONSENT_GRANTED_SQL:CONSENT_NOT_DENIED_SQL,[r.family_id]);tx.assert(COOLDOWN_SQL,[r.family_id,v.cutoff,existingAskId]);
  // Bind exact effective configuration to the transaction; noncanonical stored JSON can conservatively conflict.
  const keys=Object.keys(REFERRAL_SETTINGS) as (keyof ReferralSettings)[];
  const configSql='SELECT 1 WHERE COALESCE((SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL),?2)=?3';
  for(const k of keys)tx.assert(configSql,[REFERRAL_SETTINGS[k],JSON.stringify(REFERRAL_DEFAULTS[k]),JSON.stringify(v.settings[k])]);
  tx.assert(configSql,['finance.overdue_grace_days',JSON.stringify(configDefinition('finance.overdue_grace_days').default),JSON.stringify(v.graceDays)]);
  // Actual billing must add its own authoritative snapshot/commit guard in Claude integration. Fake has no DB balance.
}
type EventResult={status:'suggested'|'existing';askId:string}|{status:'skipped'};
async function existingReportAsk(db:D1Database,p:EventPayloads['progressReport.sent']){return db.prepare('SELECT id FROM referral_asks WHERE family_id=?1 AND referral_trigger_ref_id=?2').bind(p.familyId,p.reportId).first<{id:string}>();}
export async function simulateReferralProgressEvent(env:Pick<Env,'APP_ENV'|'DB'>,tx:Tx,now:Date,p:EventPayloads['progressReport.sent'],adapter:FakeReferralBillingAdapter):Promise<EventResult>{
  if(env.APP_ENV!=='local'||!(adapter instanceof FakeReferralBillingAdapter)||!tx.actor.startsWith('handler:')||tx.pending!==0)return forbidden();
  id(p.reportId);id(p.familyId);const prior=await existingReportAsk(env.DB,p);if(prior)return {status:'existing',askId:prior.id};
  const checked=await checkReferralEligibility(env.DB,now,p.familyId,p.reportId,adapter);if(!checked.eligible)return {status:'skipped'};
  const v=checked.value;guardReferralEligibility(tx,v);tx.assert(REPORT_UNUSED_SQL,[p.reportId]);
  if(await billingStatus(adapter,p.familyId,now,v.graceDays)!=='clear')return {status:'skipped'};
  const key=stageReferralSuggestion(tx,p.familyId,p.reportId,v.report.current_version,v.report.trigger_key,now);
  try{await tx.commit();return {status:'suggested',askId:key};}catch(e){
    if(!(e instanceof ApiError&&e.code==='conflict')&&!/UNIQUE constraint failed: referral_|family_closed/.test(String(e)))throw e;
    const winner=await existingReportAsk(env.DB,p);if(winner)return {status:'existing',askId:winner.id};
    // A competing family suggestion or a state/config change wins; no silent retry of stale eligibility.
    return {status:'skipped'};
  }
}
export interface ReferralTaskIntent {scope:'family';typeKey:'referral_ask';familyId:string;assigneeId:string;dedupeKey:string;dueAt:string;contact:true;askId:string;revision:number}
export interface ReferralTaskPlan {create:ReferralTaskIntent|null;settle:{dedupeKey:string;action:'complete'|'cancel';askId:string;revision:number}|null}
export async function planReferralTask(db:D1Database,now:Date,askId:string,adapter:ReferralBillingRead):Promise<ReferralTaskPlan>{
  const a=await db.prepare('SELECT '+ASK_COLS+' FROM referral_asks a WHERE a.id=?1 AND a.deleted_at IS NULL').bind(id(askId)).first<AskRow>();
  const empty:ReferralTaskPlan={create:null,settle:null};if(!a)return empty;
  const key='referral_ask:'+a.id,task=await db.prepare('SELECT status FROM tasks WHERE dedupe_key=?1').bind(key).first<{status:string}>();
  const settle=(action:'complete'|'cancel'):ReferralTaskPlan=>task?.status==='open'?{create:null,settle:{dedupeKey:key,action,askId:a.id,revision:a.revision}}:empty;
  if(a.status==='asked'||a.status==='closed')return settle('complete');
  if(a.status!=='suggested'||!a.referral_trigger_ref_id)return settle('cancel');
  const c=await checkReferralEligibility(db,now,a.family_id,a.referral_trigger_ref_id,adapter,a.id,true);
  if(!c.eligible||c.value.report.current_version!==a.referral_report_version||c.value.report.trigger_key!==a.referral_trigger_key)return settle('cancel');
  if(task)return empty;
  const assignee=await db.prepare("SELECT u.id FROM families f JOIN users u ON u.id=f.assignee_id WHERE f.id=?1 AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('sales','owner','admin')").bind(a.family_id).first<{id:string}>();
  if(!assignee)return settle('cancel');
  return {create:{scope:'family',typeKey:'referral_ask',familyId:a.family_id,assigneeId:assignee.id,dedupeKey:key,dueAt:a.created_at,contact:true,askId:a.id,revision:a.revision},settle:null};
}

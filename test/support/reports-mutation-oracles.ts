import { env } from 'cloudflare:test';
import { expect } from 'vitest';
export type Scalar=string|number|null;
export type Row=Record<string,Scalar>;
export type Relation={columns:string[];rows:Row[]};
export type Fixture=Record<string,Relation>;
export const at='2026-11-16T12:00:00.000Z',later='2026-11-17T12:00:00.000Z',earlier='2026-11-15T12:00:00.000Z',expiry='2026-12-16T12:00:00.000Z';
export const common:Row={id:'demo_row',created_at:at,created_by:'user:demo_owner',updated_at:at,deleted_at:null};
export const family:Row={id:'demo_family',deleted_at:null,merged_into_id:null,anonymized_at:null,contact_opt_out:0};
export const user:Row={id:'demo_owner',role:'owner',active:1,deleted_at:null};
export const rel=(row:Row,...more:Row[]):Relation=>({columns:Object.keys(row),rows:[row,...more]});
export const empty=(row:Row):Relation=>({columns:Object.keys(row),rows:[]});
export const sql=async(name:string,type='table')=>{const r=await env.DB.prepare('SELECT sql FROM sqlite_master WHERE type=?1 AND name=?2').bind(type,name).first<{sql:string}>();if(!r?.sql)throw Error('missing installed '+type+' '+name);return r.sql;};
export const run=(q:string)=>env.DB.prepare(q).run();
export async function query<T>(f:Fixture,select:string){
 const entries=Object.entries(f),ctes=entries.map(([name,r],i)=>name+' AS (SELECT '+r.columns.map(c=>"json_extract(value,'$."+c+"') AS "+c).join(',')+' FROM json_each(?'+(i+1)+'))');
 return (await env.DB.prepare('WITH RECURSIVE '+ctes.join(',')+' '+select).bind(...entries.map(([,r])=>JSON.stringify(r.rows))).all<T>()).results;
}
export async function evaluate(p:string,f:Fixture,check=false){const rows=await query<{result:number}>(f,'SELECT CASE WHEN ('+p+') '+(check?'IS FALSE THEN 0 ELSE 1':'THEN 1 ELSE 0')+' END AS result FROM candidate'+(f.previous?',previous':''));expect(rows).toHaveLength(1);return rows[0]!.result;}
export function checks(ddl:string){const result:string[]=[];for(const m of ddl.matchAll(/\bCHECK\s*\(/gi)){let depth=1,quote=false,i=m.index!+m[0].length;const start=i;for(;i<ddl.length&&depth;i++){const c=ddl[i];if(c==="'"){if(quote&&ddl[i+1]==="'"){i++;continue;}quote=!quote;}else if(!quote){if(c==='(')depth++;if(c===')')depth--;}}if(depth)throw Error('unbalanced CHECK');result.push(ddl.slice(start,i-1));}return result;}
export function whens(ddl:string){return [...ddl.matchAll(/\bCASE\s+WHEN\s+([\s\S]*?)\s+THEN\s+RAISE\s*\(/gi)].map(m=>m[1]!.replace(/\bNEW\./g,'candidate.').replace(/\bOLD\./g,'previous.'));}
export type Schema={table:string;row:Row;bads:Row[]};
const define=(table:string,row:Row,bads:Row[]):Schema=>({table,row:{...common,...row},bads});
const f={family_id:'demo_family'},review={reviewed_at:null,reviewed_by:null},draft={assistant_draft_id:'12345678-1234-4123-8123-123456789abc',assistant_revision:1,assistant_version:1,assistant_action:'proposed',assistant_status:'pending',assistant_engine_key:'offline_v1',assistant_signal_key:'followup_no_reply',assistant_language_key:'ar',assistant_style_key:'standard',assistant_creator_id:user.id!,assistant_actor_id:user.id!,assistant_actor_role:'owner',assistant_day:'2026-11-16',assistant_expires_at:expiry};
const counts={weekly_new:100,weekly_qualified:80,weekly_booked:60,weekly_attended:40,weekly_subscribed:20,weekly_stopped:20},metricNames=['analytics_academy_families','analytics_qualified','analytics_trial_booked','analytics_trial_attended','analytics_new_subscribers','analytics_first_paid','analytics_first_revenue_minor','analytics_empty','analytics_out_of_market','analytics_price_objection'];
const metricValues=[100,80,60,40,20,10,100,5,5,5];
const warning=(prefix:string,extra:Row)=>({...f,[prefix+'_status']:'pending',[prefix+'_reviewed_at']:null,[prefix+'_reviewed_by']:null,...extra});
const warningBad=(p:string)=>[{[p+'_reviewed_by']:user.id!},{[p+'_reviewed_at']:earlier,[p+'_reviewed_by']:user.id!},{[p+'_status']:'reviewed'}];
export const schemas:Schema[]=[
 define('progress_report_versions',{...f,report_id:'demo_report',subscription_id:'demo_subscription',month:'2026-11',version:1,memorized_from:'a',memorized_to:'b',report_level_key:'beginner',rating:3,surah_completed:0,teacher_notes:'fake',correction_reason_key:null},[
  {month:'bad'},{version:0},{memorized_from:''},{memorized_to:''},{report_level_key:'bad'},{rating:6},{surah_completed:2},{teacher_notes:''},{correction_reason_key:'bad'},{deleted_at:at}]),
 define('progress_reports',{...f,id:'demo_report',subscription_id:'demo_subscription',child_id:'demo_child',teacher_id:'demo_teacher',month:'2026-11',current_version:1,revision:1,status:'draft',submitted_at:null,...review,sent_to_parent_at:null,sent_by:null},[
  {month:'bad'},{current_version:0},{revision:0},{status:'bad'},{deleted_at:at},{submitted_at:at},{reviewed_at:at,reviewed_by:user.id!},{reviewed_by:user.id!},{sent_to_parent_at:at,sent_by:user.id!},{sent_by:user.id!}]),
 define('referral_asks',{...f,referral_trigger_key:'manual',referral_trigger_ref_id:null,referral_report_version:null,referral_outcome:'pending',status:'suggested',asked_at:null,asked_by:null,referral_delivery_kind:null,revision:1},[
  {referral_trigger_key:'bad'},{referral_report_version:0},{referral_outcome:'bad'},{status:'bad'},{referral_delivery_kind:'bad'},{revision:0},{asked_by:user.id!},{referral_delivery_kind:'fake'},{asked_at:at,asked_by:user.id!,referral_delivery_kind:'fake'},{status:'asked'},{referral_report_version:1},{referral_trigger_ref_id:'demo_report',referral_report_version:1}]),
 define('referral_contact_preferences',{...f,referral_consent_state:'granted',referral_consent_method:'form',recorded_at:at,recorded_by:user.id!,revision:1},[
  {referral_consent_state:'bad'},{referral_consent_method:'bad'},{revision:0},{referral_consent_method:null}]),
 define('testimonial_consents',{...f,child_id:null,testimonial_scope_key:'ads',testimonial_quote_text:'fake',testimonial_evidence_ref:'demo_evidence',testimonial_method:'form',consent_given_at:at,recorded_by:user.id!,withdrawn_at:null,withdrawn_by:null,revision:1},[
  {testimonial_scope_key:'bad'},{testimonial_quote_text:''},{testimonial_evidence_ref:''},{testimonial_method:'bad'},{revision:0},{child_id:'demo_child'},{withdrawn_by:user.id!}]),
 define('audience_contact_preferences',{...f,audience_consent_state:'granted',audience_consent_method:'form',audience_consent_evidence_ref:'demo_evidence',audience_purpose_key:'marketing_audience',audience_revision:1,audience_recorded_at:at,audience_recorded_by:user.id!,audience_withdrawn_at:null,audience_withdrawn_by:null},[
  {audience_consent_state:'bad'},{audience_consent_method:'bad'},{audience_consent_evidence_ref:''},{audience_purpose_key:'bad'},{audience_revision:0},{audience_withdrawn_by:user.id!},{audience_consent_state:'withdrawn'}]),
 define('segments',{audience_segment_key:'global',audience_filter_key:'stage_is',audience_filter_value:'qualified',audience_revision:1},[{audience_segment_key:'bad'},{audience_revision:0},{audience_filter_value:'bad'}]),
 define('ad_analytics_dimensions',{analytics_fixture_key:'demo_v1',analytics_account:'usd',analytics_campaign_key:'1',analytics_adset_key:'2',analytics_ad_key:'3',analytics_platform_key:'facebook',analytics_objective_key:'messages',analytics_business_key:'demo_inbox_a',analytics_currency:'USD'},[
  {analytics_fixture_key:'bad'},{analytics_account:'bad'},{analytics_campaign_key:'x'},{analytics_adset_key:'x'},{analytics_ad_key:'x'},{analytics_platform_key:'bad'},{analytics_objective_key:'bad'},{analytics_business_key:'bad'},{analytics_currency:'EGP'}]),
 define('ad_analytics_fixture_monthly',{analytics_dimension_id:'demo_dimension',analytics_fixture_key:'demo_v1',analytics_month:'2026-01',analytics_currency:'USD',...Object.fromEntries(metricNames.map((k,i)=>[k,metricValues[i]!]))},[
  {analytics_fixture_key:'bad'},{analytics_month:'bad'},{analytics_currency:'bad'},...metricNames.map(k=>({[k]:-1})),{analytics_qualified:101},{analytics_first_paid:0},{analytics_empty:101}]),
 define('assistant_draft_history',draft,[
  {assistant_draft_id:'bad'},{assistant_revision:0},{assistant_version:2},{assistant_action:'bad'},{assistant_status:'bad'},{assistant_engine_key:'bad'},{assistant_signal_key:'bad'},{assistant_language_key:'bad'},{assistant_style_key:'bad'},{assistant_actor_role:'bad'},{assistant_day:'bad'},{assistant_expires_at:'bad'},{created_at:'bad'},{created_by:'bad'},{updated_at:later},{deleted_at:at},{assistant_expires_at:at},{assistant_status:'approved'}]),
 define('assistant_weekly_fixtures',{weekly_start:'2026-11-09',weekly_end:'2026-11-16',weekly_catalog_key:'weekly_demo_v1'},[
  {weekly_start:'2026-11-10'},{weekly_end:'2026-11-17'},{weekly_catalog_key:'bad'},{created_at:'bad'},{updated_at:later},{deleted_at:at}]),
 define('assistant_weekly_release_ledger',{weekly_start:'2026-11-09',weekly_floor:20,...counts},[
  {weekly_floor:19},...Object.keys(counts).map(k=>({[k]:19})),{created_at:'bad'},{updated_at:later},{deleted_at:at},{weekly_new:null}]),
 define('assistant_weekly_summary_history',{weekly_start:'2026-11-09',weekly_revision:1,weekly_version:1,weekly_language:'ar',weekly_action:'proposed',weekly_status:'pending',weekly_creator_id:user.id!,weekly_actor_id:user.id!,weekly_actor_role:'owner',weekly_day:'2026-11-16',weekly_expires_at:expiry},[
  {weekly_revision:0},{weekly_version:2},{weekly_language:'bad'},{weekly_action:'bad'},{weekly_status:'bad'},{weekly_actor_role:'bad'},{weekly_day:'bad'},{weekly_expires_at:'bad'},{created_at:'bad'},{updated_at:later},{deleted_at:at},{created_by:'bad'},{weekly_status:'approved'}]),
 define('assistant_priority_history',{priority_fixture_key:'demo_hot',priority_revision:1,priority_version:1,priority_engine_key:'priority_offline_v1',priority_policy_json:'{}',priority_outcome:'suggested',priority_reason_key:'scored',priority_score:80,priority_value:'hot',priority_action:'proposed',priority_status:'pending',priority_creator_id:user.id!,priority_actor_id:user.id!,priority_actor_role:'owner',priority_day:'2026-11-16',priority_valid_until:later,priority_retain_until:expiry},[
  {priority_fixture_key:'bad'},{priority_revision:0},{priority_version:2},{priority_engine_key:'bad'},{priority_policy_json:'[]'},{priority_outcome:'bad'},{priority_reason_key:'bad'},{priority_action:'bad'},{priority_status:'bad'},{priority_actor_role:'bad'},{priority_day:'bad'},{priority_valid_until:'bad'},{priority_retain_until:'bad'},{created_at:'bad'},{created_by:'bad'},{updated_at:later},{deleted_at:at},{priority_valid_until:at},{priority_score:101},{priority_fixture_key:'demo_optout'},{priority_fixture_key:'demo_conflict'},{priority_status:'approved'}]),
 define('family_reschedule_warnings',warning('reschedule_warning',{reschedule_warning_threshold:3,reschedule_warning_window_days:30,reschedule_warning_as_of:at}),[
  {reschedule_warning_status:'bad'},{reschedule_warning_threshold:0},{reschedule_warning_window_days:0},{reschedule_warning_as_of:'bad'},{reschedule_warning_reviewed_at:'bad'},{created_at:'bad'},{updated_at:earlier},{deleted_at:at},...warningBad('reschedule_warning'),{reschedule_warning_threshold:null}]),
 define('family_absence_warnings',warning('absence_warning',{absence_warning_subscription_key:'demo_subscription',absence_warning_threshold:2,absence_warning_as_of:at,absence_warning_streak_end:earlier,absence_warning_conflict_at:null}),[
  {absence_warning_subscription_key:'bad'},{absence_warning_status:'bad'},{absence_warning_threshold:1},{absence_warning_as_of:'bad'},{absence_warning_streak_end:'bad'},{absence_warning_conflict_at:'bad'},{absence_warning_reviewed_at:'bad'},{created_at:'bad'},{updated_at:earlier},{deleted_at:at},{absence_warning_reviewed_by:user.id!},{absence_warning_reviewed_at:earlier,absence_warning_reviewed_by:user.id!},{absence_warning_conflict_at:earlier},{absence_warning_status:'reviewed'},{absence_warning_threshold:null}]),
 define('family_satisfaction_followups',warning('satisfaction_followup',{satisfaction_followup_subscription_key:'demo_subscription',satisfaction_followup_start_date:'2026-11-02',satisfaction_followup_days:14,satisfaction_followup_due_date:'2026-11-16',satisfaction_followup_cairo_day:'2026-11-16'}),[
  {satisfaction_followup_subscription_key:'bad'},{satisfaction_followup_status:'bad'},{satisfaction_followup_start_date:'bad'},{satisfaction_followup_days:6},{satisfaction_followup_due_date:'bad'},{satisfaction_followup_cairo_day:'bad'},{satisfaction_followup_reviewed_at:'bad'},{created_at:'bad'},{updated_at:earlier},{deleted_at:at},...warningBad('satisfaction_followup'),{satisfaction_followup_due_date:'2026-11-15'}])
];
export function base(table:string):Row{const s=schemas.find(s=>s.table===table);if(!s)throw Error('unknown fixture '+table);return {...s.row};}

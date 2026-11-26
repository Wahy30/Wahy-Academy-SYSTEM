// N2: pure trial utility-intent planner. No clock, DB, adapter, random IDs or message text.
import { configDefinition, isConfigValue } from '../../config/registry';
import type { ConfigValues } from '../../config/read';
import { addDays, isIanaZone, utcToZoned, zonedToUtc } from '../../shared/time';

export const REMINDER_SETTING_KEYS=['notifications.trial_reminder_24h_lead_hours','notifications.trial_reminder_1h_lead_hours','notifications.quiet_hours_start','notifications.quiet_hours_end'] as const;
export type ReminderSettings=ConfigValues<(typeof REMINDER_SETTING_KEYS)[number]>;
export type ReminderChannel='whatsapp'|'email';
export type ReminderKind='trial_reminder_24h'|'trial_reminder_1h';
export interface ReminderTrial{id:string;family_id:string;starts_at:string;status:string;deleted_at:string|null;rescheduled_from_id:string|null;previous_starts_at:string|null}
export interface ReminderFamily{id:string;contact_opt_out:number;deleted_at:string|null;merged_into_id:string|null;anonymized_at:string|null;timezone:string|null;language:string|null;channels:readonly ReminderChannel[]}
export interface ReminderIntent{family_id:string;trial_id:string;kind:ReminderKind;channel:ReminderChannel;template_key:ReminderKind;language:'ar'|'en';dedupe_key:string;scheduled_at:string;expires_at:string;status:'pending';attempts:0;next_attempt_at:string}
export type SkipReason='invalid_settings'|'trial_unavailable'|'trial_expired'|'same_start_rebook'|'unknown_predecessor'|'family_unavailable'|'opt_out'|'missing_timezone'|'unsupported_language'|'no_channel'|'duplicate'|'late'|'quiet_hours_after_trial'|'invalid_quiet_end';
export interface ReminderSkip{trial_id:string;kind?:ReminderKind;channel?:ReminderChannel;reason:SkipReason}
export const PLANNING_WINDOW_MS=5*60_000; // half-open lookahead matches the existing five-minute cron; no lateness grace.
export const reminderKey=(trialId:string,kind:ReminderKind,channel:ReminderChannel)=>trialId+':'+kind+':'+channel;
const instant=(s:string)=>{const n=Date.parse(s);return Number.isFinite(n)&&new Date(n).toISOString()===s?n:NaN;};
const quiet=(hour:number,start:number,end:number)=>start<end?hour>=start&&hour<end:hour>=start||hour<end;
export function validReminderSettings(s:ReminderSettings){
  return REMINDER_SETTING_KEYS.every(k=>isConfigValue(configDefinition(k),s[k]))
    &&s['notifications.trial_reminder_24h_lead_hours']>s['notifications.trial_reminder_1h_lead_hours']
    &&s['notifications.quiet_hours_start']!==s['notifications.quiet_hours_end'];
}
function adjustDue(nominal:number,tz:string,start:number,end:number):number|null{
  const local=utcToZoned(new Date(nominal),tz),hour=Number(local.time.slice(0,2));
  if(!quiet(hour,start,end))return nominal;
  const day=start>end&&hour>=start?addDays(local.date,1):local.date;
  const adjusted=zonedToUtc(day,String(end).padStart(2,'0')+':00',tz).getTime();
  // DST gaps use the shared compatible conversion. Fail closed if the resolved instant is not safe.
  return adjusted>nominal&&!quiet(Number(utcToZoned(new Date(adjusted),tz).time.slice(0,2)),start,end)?adjusted:null;
}
/** Existing dedupe keys include terminal rows. Future candidates outside this tick are not skips. */
export function planTrialReminders(trials:readonly ReminderTrial[],families:readonly ReminderFamily[],now:Date,settings:ReminderSettings,existing:readonly string[]=[]):{rows:ReminderIntent[];skipped:ReminderSkip[]}{
  const rows:ReminderIntent[]=[],skipped:ReminderSkip[]=[],seen=new Set(existing),byFamily=new Map(families.map(f=>[f.id,f])),clock=now.getTime();
  if(!Number.isFinite(clock))throw new RangeError('invalid reminder clock');
  const valid=validReminderSettings(settings),qs=settings['notifications.quiet_hours_start'],qe=settings['notifications.quiet_hours_end'];
  for(const t of trials){
    const skip=(reason:SkipReason,kind?:ReminderKind,channel?:ReminderChannel)=>skipped.push({trial_id:t.id,reason,...(kind?{kind}:{}),...(channel?{channel}:{})});
    if(!valid){skip('invalid_settings');continue;}
    const start=instant(t.starts_at);
    if(t.status!=='booked'||t.deleted_at!==null||!Number.isFinite(start)){skip('trial_unavailable');continue;}
    if(start<=clock){skip('trial_expired');continue;}
    if(t.rescheduled_from_id!==null){
      if(t.previous_starts_at===null||!Number.isFinite(instant(t.previous_starts_at))){skip('unknown_predecessor');continue;}
      if(t.previous_starts_at===t.starts_at){skip('same_start_rebook');continue;}
    }
    const f=byFamily.get(t.family_id);
    if(!f||f.deleted_at!==null||f.merged_into_id!==null||f.anonymized_at!==null){skip('family_unavailable');continue;}
    if(f.contact_opt_out!==0){skip('opt_out');continue;}
    if(!isIanaZone(f.timezone)){skip('missing_timezone');continue;}
    if(f.language!=='ar'&&f.language!=='en'){skip('unsupported_language');continue;}
    const channels=[...new Set(f.channels)].filter(c=>c==='whatsapp'||c==='email');
    if(!channels.length){skip('no_channel');continue;}
    const kinds=[['trial_reminder_24h',settings['notifications.trial_reminder_24h_lead_hours']],['trial_reminder_1h',settings['notifications.trial_reminder_1h_lead_hours']]] as const;
    for(const [kind,lead] of kinds){
      const due=adjustDue(start-lead*3600000,f.timezone,qs,qe);
      for(const channel of channels){
        const key=reminderKey(t.id,kind,channel);
        if(seen.has(key)){skip('duplicate',kind,channel);continue;}
        if(due===null){skip('invalid_quiet_end',kind,channel);continue;}
        if(due>=start){skip('quiet_hours_after_trial',kind,channel);continue;}
        if(due<clock){skip('late',kind,channel);continue;}
        if(due>=clock+PLANNING_WINDOW_MS)continue;
        const scheduled=new Date(due).toISOString();
        rows.push({family_id:f.id,trial_id:t.id,kind,channel,template_key:kind,language:f.language,dedupe_key:key,scheduled_at:scheduled,expires_at:t.starts_at,status:'pending',attempts:0,next_attempt_at:scheduled});
        seen.add(key);
      }
    }
  }
  return {rows,skipped};
}

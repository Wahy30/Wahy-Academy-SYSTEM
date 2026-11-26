// Q15: advisory review timing only, unwired. No payment facts, decisions, tasks, writes or events.
import { configDefinition, isConfigValue } from '../../config/registry';
import { readConfigs, type ConfigValues } from '../../config/read';

export const REVIEW_MARKER_SETTING_KEYS=['payment.request_reminder_hours','payment.request_escalation_days','payment.request_late_review_days'] as const;
export type ReviewMarkerSettings=ConfigValues<(typeof REVIEW_MARKER_SETTING_KEYS)[number]>;
export const readReviewMarkerSettings=(db:D1Database):Promise<ReviewMarkerSettings>=>readConfigs(db,REVIEW_MARKER_SETTING_KEYS);
const KINDS=['reminder','escalation','late'] as const;
export type ReviewMarkerKind=(typeof KINDS)[number];
export interface ReviewItem{readonly id:string;readonly created_at:string;readonly status:string;readonly recorded_markers:readonly ReviewMarkerKind[]}
export interface ReviewMarker{item_id:string;marker:ReviewMarkerKind;due_at:string;reason_code: 'review_reminder_due'|'review_escalation_due'|'review_late_due'}
export type ReviewSkip={reason_code:'invalid_settings'|'invalid_clock'}|{item_id:string;reason_code:'invalid_item'|'duplicate_item'|'invalid_created_at'|'future_created_at'|'invalid_marker_history'};
export interface ReviewMarkerPlan{markers:ReviewMarker[];skipped:ReviewSkip[]}
const HOUR=3600000,DAY=24*HOUR;
const validKind=(v:unknown):v is ReviewMarkerKind=>typeof v==='string'&&(KINDS as readonly string[]).includes(v);
const instant=(s:unknown)=>{
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s))return NaN;
  const n=Date.parse(s);return Number.isFinite(n)&&new Date(n).toISOString()===s?n:NaN;
};
function offsets(settings:unknown):readonly number[]|null{
  if(typeof settings!=='object'||settings===null||Array.isArray(settings))return null;
  const s=settings as Record<string,unknown>;
  const [reminder,escalation,late]=REVIEW_MARKER_SETTING_KEYS.map(k=>Object.prototype.hasOwnProperty.call(s,k)?s[k]:undefined);
  if(!isConfigValue(configDefinition(REVIEW_MARKER_SETTING_KEYS[0]),reminder)||!isConfigValue(configDefinition(REVIEW_MARKER_SETTING_KEYS[1]),escalation)||!isConfigValue(configDefinition(REVIEW_MARKER_SETTING_KEYS[2]),late))return null;
  const r=reminder*HOUR,e=escalation*DAY,l=late*DAY;
  return r<e&&e<l?[r,e,l]:null;
}
/** Highest due only; recorded equal/higher suppresses older kinds permanently. Caller supplies complete marker history.
 * due_at is the original UTC threshold, never the catch-up time. No implicit clock or side effects.
 */
export function planReviewMarkers(items:readonly ReviewItem[],now:Date,settings:unknown):ReviewMarkerPlan{
  const markers:ReviewMarker[]=[],skipped:ReviewSkip[]=[],delays=offsets(settings);
  if(!delays)return {markers,skipped:[{reason_code:'invalid_settings'}]};
  const clock=now instanceof Date?now.getTime():NaN;
  if(!Number.isFinite(clock))return {markers,skipped:[{reason_code:'invalid_clock'}]};
  const counts=new Map<string,number>(),reported=new Set<string>();
  for(const item of items)counts.set(item.id,(counts.get(item.id)??0)+1);
  for(const item of items){
    if(item.status!=='pending')continue;
    const id=item.id;
    if(typeof id!=='string'||!id.trim()){skipped.push({item_id:'',reason_code:'invalid_item'});continue;}
    if(counts.get(id)!>1){if(!reported.has(id)){reported.add(id);skipped.push({item_id:id,reason_code:'duplicate_item'});}continue;}
    const created=instant(item.created_at);
    if(!Number.isFinite(created)){skipped.push({item_id:id,reason_code:'invalid_created_at'});continue;}
    if(created>clock){skipped.push({item_id:id,reason_code:'future_created_at'});continue;}
    if(!Array.isArray(item.recorded_markers)||![...item.recorded_markers].every(validKind)){skipped.push({item_id:id,reason_code:'invalid_marker_history'});continue;}
    let highestDue=-1;
    for(let i=0;i<delays.length;i++)if(clock-created>=delays[i]!)highestDue=i;
    if(highestDue<0||item.recorded_markers.some(k=>KINDS.indexOf(k)>=highestDue))continue;
    const marker=KINDS[highestDue]!;
    markers.push({item_id:id,marker,due_at:new Date(created+delays[highestDue]!).toISOString(),reason_code:'review_'+marker+'_due' as ReviewMarker['reason_code']});
  }
  return {markers,skipped};
}

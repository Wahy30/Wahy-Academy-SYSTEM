// Q3 pilot: advisory overdue markers only. Unconfirmed, owner to confirm.
import { configDefinition,isConfigValue } from '../../config/registry';
import { readConfigs,type ConfigValues } from '../../config/read';
import { addDays,CAIRO_TZ,isIsoDate,zonedToUtc } from '../../shared/time';

export const OVERDUE_SETTING_KEYS=['finance.overdue_grace_days'] as const;
export type OverdueSettings=ConfigValues<(typeof OVERDUE_SETTING_KEYS)[number]>;
export const readOverdueSettings=(db:D1Database):Promise<OverdueSettings>=>readConfigs(db,OVERDUE_SETTING_KEYS);
export type OverdueMarkerKind='overdue';
export interface OverdueItem{readonly id:string;readonly due_date:string;readonly status:string;readonly recorded_markers:readonly OverdueMarkerKind[]}
export interface OverdueMarker{item_id:string;marker:OverdueMarkerKind;due_at:string;reason_code:'invoice_overdue_due'}
export type OverdueSkip={reason_code:'invalid_settings'|'invalid_clock'}|{item_id:string;reason_code:'invalid_item'|'duplicate_item'|'invalid_due_date'|'invalid_marker_history'};
export interface OverduePlan{markers:OverdueMarker[];skipped:OverdueSkip[]}

function graceDays(settings:unknown):number|null{
  if(!settings||typeof settings!=='object'||Array.isArray(settings))return null;
  const key=OVERDUE_SETTING_KEYS[0],value=Object.prototype.hasOwnProperty.call(settings,key)?(settings as Record<string,unknown>)[key]:undefined;
  return isConfigValue(configDefinition(key),value)?value:null;
}
/** Pilot Q3: due_date is inclusive in Africa/Cairo. Allow the next grace calendar days in full.
 * First overdue instant = local 00:00 on due_date + grace + 1 days, compatible DST conversion
 * (gap moves forward, repeated time uses earlier instant). Never count elapsed 24-hour days.
 * Caller supplies complete recorded marker history. Same inputs produce the same plan;
 * recording 'overdue' suppresses later proposals, even after grace changes. No writes or events.
 */
export function planOverdueMarkers(items:readonly OverdueItem[],now:Date,settings:unknown):OverduePlan{
  const markers:OverdueMarker[]=[],skipped:OverdueSkip[]=[],grace=graceDays(settings);
  if(grace===null)return {markers,skipped:[{reason_code:'invalid_settings'}]};
  const clock=now instanceof Date?now.getTime():NaN;
  if(!Number.isFinite(clock))return {markers,skipped:[{reason_code:'invalid_clock'}]};
  const counts=new Map<string,number>(),reported=new Set<string>();
  for(const item of items)counts.set(item.id,(counts.get(item.id)??0)+1);
  for(const item of items){
    if(item.status!=='open'&&item.status!=='partial')continue;
    const id=item.id;
    if(typeof id!=='string'||!id.trim()){skipped.push({item_id:'',reason_code:'invalid_item'});continue;}
    if(counts.get(id)!>1){if(!reported.has(id)){reported.add(id);skipped.push({item_id:id,reason_code:'duplicate_item'});}continue;}
    if(!isIsoDate(item.due_date)){skipped.push({item_id:id,reason_code:'invalid_due_date'});continue;}
    const day=addDays(item.due_date,grace+1);
    if(!isIsoDate(day)){skipped.push({item_id:id,reason_code:'invalid_due_date'});continue;}
    if(!Array.isArray(item.recorded_markers)||![...item.recorded_markers].every(k=>k==='overdue')){skipped.push({item_id:id,reason_code:'invalid_marker_history'});continue;}
    if(item.recorded_markers.includes('overdue'))continue;
    const due=zonedToUtc(day,'00:00',CAIRO_TZ);
    if(clock<due.getTime())continue;
    markers.push({item_id:id,marker:'overdue',due_at:due.toISOString(),reason_code:'invoice_overdue_due'});
  }
  return {markers,skipped};
}

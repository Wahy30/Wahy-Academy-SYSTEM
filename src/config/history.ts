// Pure builder: no clock, random ID, database or authorization side effects.
import { ApiError } from '../contracts/api';
import type { ApiErrorReason } from '../contracts/api';
import type { AuditEntry } from '../contracts/module';
import type { ActorRef } from '../contracts/types';
import { CONFIG_REGISTRY, isConfigValue, type ConfigKey } from './registry';

export interface ConfigChangeInput{id:string;key:string;oldValue:unknown;newValue:unknown;actor:ActorRef;reason:unknown;now:Date}
export interface HistoryRow{id:string;setting_key:ConfigKey;old_value_json:string;new_value_json:string;changed_by:ActorRef;changed_at:string;reason:string;effective_from:string}
const invalid = (message:string, reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', message, reason, field); };
export function buildConfigChange(input:ConfigChangeInput):{historyRow:HistoryRow;auditEntry:AuditEntry}{
  const definition=CONFIG_REGISTRY.find(d=>d.key===input.key);
  if(!definition||definition.class!==2)return invalid('unknown or non-editable config key', 'field_unknown', 'key');
  // The old value is the resolved effective value, never arbitrary raw settings text.
  if(!isConfigValue(definition,input.oldValue)||!isConfigValue(definition,input.newValue))return invalid('invalid config value', 'field_invalid_format', 'value');
  const oldJson=JSON.stringify(input.oldValue),newJson=JSON.stringify(input.newValue);
  if(oldJson===newJson)return invalid('config change has no effect', 'invalid_state');
  if(typeof input.reason!=='string'||!input.reason.trim()||Array.from(input.reason).length>200||input.reason.includes('\0')||/[\uD800-\uDFFF]/u.test(input.reason))return invalid('config change reason required (max 200 characters)', 'field_required', 'reason');
  if(typeof input.id!=='string'||!/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(input.id))return invalid('invalid config history id', 'field_invalid_format', 'id');
  if(typeof input.actor!=='string'||!/^user:[A-Za-z0-9_-]{1,128}$/.test(input.actor))return invalid('config change requires a human actor', 'field_invalid_format', 'actor');
  if(!(input.now instanceof Date)||!Number.isFinite(input.now.getTime()))return invalid('invalid config change time', 'field_invalid_format', 'now');
  const at=input.now.toISOString();if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(at))return invalid('invalid config change time', 'field_invalid_format', 'now');
  const historyRow:HistoryRow={id:input.id,setting_key:definition.key,old_value_json:oldJson,new_value_json:newJson,changed_by:input.actor,changed_at:at,reason:input.reason.trim(),effective_from:at};
  // Reason lives in the history row, not duplicated into the general audit log.
  const auditEntry:AuditEntry={entity:'settings_change_history',entityId:input.id,action:'create',before:{setting_key:definition.key,value:input.oldValue},after:{setting_key:definition.key,value:input.newValue,changed_by:input.actor,changed_at:at,effective_from:at}};
  return {historyRow,auditEntry};
}

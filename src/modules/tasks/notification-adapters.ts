// N3.5: local selection and fail-closed gate only. No configured provider, storage or I/O.
import type { NotificationAdapter } from './notification-delivery';

export const DEFAULT_NOTIFICATION_ADAPTER='fake';
export interface NotificationAdapterRegistry{get(key:string):NotificationAdapter|undefined}
export interface NotificationAdapterConfigReader{read():Promise<unknown>}
export type LiveBlockReason='config_missing'|'config_invalid'|'config_unavailable'|'adapter_key_invalid'|'adapter_unknown'|'fake_adapter'|'live_disabled'|'live_flag_invalid'|'approval_missing'|'approval_invalid';
export type LiveGate={allowed:true;key:string}|{allowed:false;reason:LiveBlockReason};
export type AdapterSelection=
  |{mode:'live';key:string;adapter:NotificationAdapter;gate:Extract<LiveGate,{allowed:true}>}
  |{mode:'fake';key:typeof DEFAULT_NOTIFICATION_ADAPTER;adapter:NotificationAdapter;gate:Extract<LiveGate,{allowed:false}>}
  |{mode:'blocked';gate:Extract<LiveGate,{allowed:false}>};
const validKey=(key:unknown):key is string=>typeof key==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(key);
const validAdapter=(adapter:unknown):adapter is NotificationAdapter=>typeof adapter==='object'&&adapter!==null&&typeof (adapter as NotificationAdapter).send==='function';
const blocked=(reason:LiveBlockReason):Extract<LiveGate,{allowed:false}>=>({allowed:false,reason});
const own=(object:Record<string,unknown>,key:string)=>Object.prototype.hasOwnProperty.call(object,key)?object[key]:undefined;
const record=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);

/** Registration is trusted runtime code, never configuration data. The fake is reserved and injected for tests. */
export function createNotificationAdapterRegistry(fake:NotificationAdapter,entries:readonly (readonly [string,NotificationAdapter])[]=[]):NotificationAdapterRegistry{
  if(!validAdapter(fake))throw new TypeError('invalid fake adapter');
  const map=new Map<string,NotificationAdapter>([[DEFAULT_NOTIFICATION_ADAPTER,fake]]);
  for(const [key,adapter] of entries){
    if(!validKey(key)||map.has(key)||!validAdapter(adapter)||adapter===fake)throw new TypeError('invalid notification adapter registration');
    map.set(key,adapter);
  }
  return Object.freeze({get:(key:string)=>map.get(key)});
}
/** Config is an untrusted decoded snapshot. Approval reference presence is not approval authentication. */
export function liveSendingGate(registry:NotificationAdapterRegistry,config:unknown):LiveGate{
  if(config===undefined||config===null)return blocked('config_missing');
  if(!record(config))return blocked('config_invalid');
  const key=own(config,'adapter_key');
  if(key!==undefined&&!validKey(key))return blocked('adapter_key_invalid');
  const selected=key===undefined?DEFAULT_NOTIFICATION_ADAPTER:key;
  if(!registry.get(selected))return blocked('adapter_unknown');
  if(selected===DEFAULT_NOTIFICATION_ADAPTER)return blocked('fake_adapter');
  const enabled=own(config,'live_sending_enabled');
  if(enabled===false||enabled===undefined)return blocked('live_disabled');
  if(enabled!==true)return blocked('live_flag_invalid');
  const approval=own(config,'approval_ref');
  if(approval===null||approval===undefined||typeof approval==='string'&&!approval.trim())return blocked('approval_missing');
  // Internal opaque approval reference only; no free text or credential material.
  if(typeof approval!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(approval))return blocked('approval_invalid');
  return {allowed:true,key:selected};
}
/** Default/fake selection is simulation only. An explicitly requested live key never silently falls back. */
export function resolveNotificationAdapter(registry:NotificationAdapterRegistry,config:unknown):AdapterSelection{
  const gate=liveSendingGate(registry,config);
  if(gate.allowed){
    const adapter=registry.get(gate.key);
    return adapter?{mode:'live',key:gate.key,adapter,gate}:{mode:'blocked',gate:blocked('adapter_unknown')};
  }
  if(gate.reason==='config_missing'||gate.reason==='fake_adapter'){
    const adapter=registry.get(DEFAULT_NOTIFICATION_ADAPTER);
    if(adapter)return {mode:'fake',key:DEFAULT_NOTIFICATION_ADAPTER,adapter,gate};
  }
  return {mode:'blocked',gate};
}
/** Future Core reader supplies an authenticated approval snapshot. Read failures never activate an adapter. */
export async function readNotificationAdapter(registry:NotificationAdapterRegistry,reader:NotificationAdapterConfigReader):Promise<AdapterSelection>{
  let config:unknown;
  try{config=await reader.read();}catch{return {mode:'blocked',gate:blocked('config_unavailable')};}
  return resolveNotificationAdapter(registry,config);
}

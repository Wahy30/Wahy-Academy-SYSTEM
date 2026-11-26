// N3.5: pure selection and injected fictional adapters only.
import { describe, expect, it } from 'vitest';
import { createNotificationAdapterRegistry, DEFAULT_NOTIFICATION_ADAPTER, liveSendingGate, readNotificationAdapter, resolveNotificationAdapter, type LiveBlockReason } from '../src/modules/tasks/notification-adapters';
import type { NotificationAdapter } from '../src/modules/tasks/notification-delivery';

const fake:NotificationAdapter={send:async()=>({status:'unavailable'})};
const other:NotificationAdapter={send:async()=>({status:'permanent'})};
const registry=createNotificationAdapterRegistry(fake,[['fictional',other]]);
const approved={adapter_key:'fictional',live_sending_enabled:true,approval_ref:'approval:fictional_1'};
describe('N3.5 adapter registry and live gate',()=>{
  it('defaults to the injected fake with live blocked; no production adapter is built in',()=>{
    const local=createNotificationAdapterRegistry(fake);
    expect(DEFAULT_NOTIFICATION_ADAPTER).toBe('fake');expect(local.get('fake')).toBe(fake);expect(local.get('fictional')).toBeUndefined();
    for(const config of [undefined,null,{}, {adapter_key:'fake'}, {...approved,adapter_key:'fake'}]){
      const selected=resolveNotificationAdapter(local,config);
      expect(selected).toEqual({mode:'fake',key:'fake',adapter:fake,gate:{allowed:false,reason:config==null?'config_missing':'fake_adapter'}});
    }
  });
  it('allows a registered non-fake only with exact true and a valid approval reference',()=>{
    expect(liveSendingGate(registry,approved)).toEqual({allowed:true,key:'fictional'});
    expect(resolveNotificationAdapter(registry,approved)).toEqual({mode:'live',key:'fictional',adapter:other,gate:{allowed:true,key:'fictional'}});
    expect(resolveNotificationAdapter(registry,Object.freeze({...approved}))).toEqual(resolveNotificationAdapter(registry,approved));
  });
  it.each([
    [undefined,'config_missing'],[null,'config_missing'],[false,'config_invalid'],[[], 'config_invalid'],['fake','config_invalid'],
    [{...approved,adapter_key:null},'adapter_key_invalid'],[{...approved,adapter_key:42},'adapter_key_invalid'],[{...approved,adapter_key:' FICTIONAL '},'adapter_key_invalid'],[{...approved,adapter_key:''},'adapter_key_invalid'],
    [{...approved,adapter_key:'missing'},'adapter_unknown'],[{...approved,adapter_key:'constructor'},'adapter_unknown'],[{...approved,adapter_key:'fake'},'fake_adapter'],[{...approved,adapter_key:undefined},'fake_adapter'],
    [{...approved,live_sending_enabled:false},'live_disabled'],[{...approved,live_sending_enabled:undefined},'live_disabled'],[{...approved,live_sending_enabled:'true'},'live_flag_invalid'],[{...approved,live_sending_enabled:1},'live_flag_invalid'],[{...approved,live_sending_enabled:null},'live_flag_invalid'],
    [{...approved,approval_ref:undefined},'approval_missing'],[{...approved,approval_ref:null},'approval_missing'],[{...approved,approval_ref:''},'approval_missing'],[{...approved,approval_ref:'   '},'approval_missing'],
    [{...approved,approval_ref:42},'approval_invalid'],[{...approved,approval_ref:'a b'},'approval_invalid'],[{...approved,approval_ref:'a'.repeat(129)},'approval_invalid'],[{...approved,approval_ref:'a\nb'},'approval_invalid'],
  ] as [unknown,LiveBlockReason][])('blocks malformed or incomplete configuration: %j (%s)',(config,reason)=>{
    expect(liveSendingGate(registry,config)).toEqual({allowed:false,reason});
    const result=resolveNotificationAdapter(registry,config);
    if(reason==='config_missing'||reason==='fake_adapter')expect(result).toEqual({mode:'fake',key:'fake',adapter:fake,gate:{allowed:false,reason}});
    else expect(result).toEqual({mode:'blocked',gate:{allowed:false,reason}});
    expect('adapter' in result?result.adapter:undefined).not.toBe(other);
  });
  it('rejects inherited configuration and accepts only own fields in a plain snapshot',()=>{
    expect(liveSendingGate(registry,Object.create(approved))).toEqual({allowed:false,reason:'config_invalid'});
    const config=Object.assign(Object.create(null),approved);
    expect(liveSendingGate(registry,config)).toEqual({allowed:true,key:'fictional'});
  });
  it('reserves fake, rejects duplicates and malformed registrations, isolates registry from entry array mutation',()=>{
    expect(()=>createNotificationAdapterRegistry(fake,[['fake',other]])).toThrow('invalid notification adapter registration');
    expect(()=>createNotificationAdapterRegistry(fake,[['fictional',other],['fictional',other]])).toThrow('invalid notification adapter registration');
    expect(()=>createNotificationAdapterRegistry(fake,[[' bad ',other]])).toThrow('invalid notification adapter registration');
    expect(()=>createNotificationAdapterRegistry(fake,[['fictional',fake]])).toThrow('invalid notification adapter registration');
    expect(()=>createNotificationAdapterRegistry(fake,[['fictional',{} as NotificationAdapter]])).toThrow('invalid notification adapter registration');
    expect(()=>createNotificationAdapterRegistry({} as NotificationAdapter)).toThrow('invalid fake adapter');
    const entries:[string,NotificationAdapter][]=[['fictional',other]],local=createNotificationAdapterRegistry(fake,entries);
    entries[0]=['changed',other];expect(local.get('fictional')).toBe(other);expect(local.get('changed')).toBeUndefined();expect(Object.isFrozen(local)).toBe(true);
  });
  it('reads configuration via injected reader; failure is blocked without leaking error text',async()=>{
    expect(await readNotificationAdapter(registry,{read:async()=>approved})).toEqual(resolveNotificationAdapter(registry,approved));
    expect(await readNotificationAdapter(registry,{read:async()=>undefined})).toEqual(resolveNotificationAdapter(registry,undefined));
    expect(await readNotificationAdapter(registry,{read:async()=>{throw new Error('FICTIONAL_PRIVATE_ERROR');}})).toEqual({mode:'blocked',gate:{allowed:false,reason:'config_unavailable'}});
  });
  it('selection never calls an adapter and approval removal blocks even after earlier selection',()=>{
    let calls=0;
    const spy:NotificationAdapter={send:async()=>{calls++;return {status:'unavailable'};}};
    const local=createNotificationAdapterRegistry(fake,[['fictional',spy]]);
    expect(resolveNotificationAdapter(local,approved).mode).toBe('live');
    expect(resolveNotificationAdapter(local,{...approved,approval_ref:undefined})).toEqual({mode:'blocked',gate:{allowed:false,reason:'approval_missing'}});
    expect(calls).toBe(0);
  });
});

it('pins adapter key length including the required initial letter (63/64 valid, 65 invalid)',()=>{
  const key63='a'.repeat(63),key64='a'.repeat(64),key65='a'.repeat(65);
  const local=createNotificationAdapterRegistry(fake,[[key63,other],[key64,other]]);
  for(const key of [key63,key64])expect(liveSendingGate(local,{...approved,adapter_key:key})).toEqual({allowed:true,key});
  expect(()=>createNotificationAdapterRegistry(fake,[[key65,other]])).toThrow('invalid notification adapter registration');
  // An injected lookup knows the key: the syntax guard itself must reject it, not adapter_unknown.
  expect(liveSendingGate({get:()=>other},{...approved,adapter_key:key65})).toEqual({allowed:false,reason:'adapter_key_invalid'});
});

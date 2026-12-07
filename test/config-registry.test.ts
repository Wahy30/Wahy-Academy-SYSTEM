/// <reference types="vite/client" />
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import decisions from '../docs/DECISIONS.md?raw';
import { CONFIG_GROUPS, CONFIG_REGISTRY, configDefinition, isConfigValue, type ConfigDefinition, type ConfigKey } from '../src/config/registry';
import { readConfig, readConfigs, resolveConfigValue } from '../src/config/read';
import { ulid } from '../src/shared/ulid';

const keys=CONFIG_REGISTRY.map(d=>d.key),at='2026-01-15T12:00:00.000Z';
const defaults={'finance.invoice_discount_cap_bps':2000,'finance.invoice_discount_owner_cap_bps':10000,'finance.sibling_discount_mode':0,'finance.sibling_discount_bps':0,'finance.sibling_discount_fixed_usd':0,'finance.sibling_discount_fixed_egp':0,'finance.sibling_discount_scope':1,'finance.overdue_grace_days':7,'finance.future_skew_minutes':5,'finance.backdate_days_sales':7,'finance.max_allocations':10,'finance.payment_terms_days':0,'finance.refunds_enabled':false,'payment.request_reminder_hours':24,'payment.request_escalation_days':3,'payment.request_late_review_days':7,'academic.capacity_block_percent':100,'subscription.retry_key_retention_hours':24,'subscription.pause_reminder_days_before':3,'general.backup_drive_enabled':0,'general.backup_every_days':1,'general.backup_keep_count':14,'notifications.quiet_hours_start':21,'notifications.quiet_hours_end':8,'notifications.max_send_attempts':5,'notifications.retry_backoff_base_minutes':5,'notifications.trial_reminder_24h_lead_hours':24,'notifications.trial_reminder_1h_lead_hours':1,'crm_sales.reply_sla_minutes':60,'crm_sales.work_start_hour':10,'crm_sales.work_end_hour':22,'crm_sales.referral_ask_cooldown_days':90,'academic.progress_report_good_rating':4,'academic.progress_report_send_days':5,'academic.progress_report_fill_day':25,'integrations.ai_enabled':0,'integrations.ai_daily_neuron_limit':8000,'integrations.paylink_auto_on_invoice':0,'integrations.email_payment_link':0,'integrations.email_overdue_reminder':0,'integrations.parent_portal_enabled':0,'crm_sales.email_followup_enabled':0,'crm_sales.email_followup_after_days':7,'crm_sales.email_followup_every_days':7,'crm_sales.email_followup_max':2,'crm_sales.market_canada':0} as const;
async function clean(){await env.DB.prepare('DELETE FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(keys)).run();}
beforeEach(clean);afterEach(clean);
async function seed(key:ConfigKey,raw:string,deleted:string|null=null){
  await env.DB.prepare('INSERT INTO settings(id,key,value_json,created_at,updated_at,deleted_at) VALUES(?1,?2,?3,?4,?4,?5)').bind(ulid(),key,raw,at,deleted).run();
}
async function snapshot(){
  return Promise.all(['settings','audit_log','events','event_handlers_done'].map(async table=>(await env.DB.prepare('SELECT * FROM '+table+' ORDER BY '+(table==='event_handlers_done'?'event_id,handler':'id')).all()).results));
}
describe('config registry metadata and decision register',()=>{
  it('exact initial keys, unique names, eleven groups and valid defaults; no security knobs',()=>{
    expect(CONFIG_GROUPS).toEqual(['general','crm_sales','subscription','academic','finance','payment','marketing','notifications','users_permissions','integrations','system_security']);
    expect(new Set(keys).size).toBe(keys.length);expect([...keys].sort()).toEqual(Object.keys(defaults).sort());
    for(const d of CONFIG_REGISTRY){
      expect(d.key).toMatch(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
      expect(CONFIG_GROUPS).toContain(d.group);expect(d.key.split('.')[0]).toBe(d.group);
      expect(d.key).not.toMatch(/token|idempotency|float/i);expect(d.class).toBe(2);
      expect(d.default).toBe(defaults[d.key]);expect(isConfigValue(d,d.default)).toBe(true);
      if(d.type==='int')expect(Number.isSafeInteger(d.min)&&Number.isSafeInteger(d.max)&&d.min<=d.max).toBe(true);
      expect(configDefinition(d.key)).toEqual(d);
    }
    expect(configDefinition('finance.max_allocations')).toMatchObject({min:1,max:50});
  });
  it('all keys have matching class, approval and sensitive audit-reason metadata in DECISIONS.md',()=>{
    const rows=decisions.split(/\r?\n/).filter(line=>/^Q\d+\s*\|/.test(line)).map(line=>line.split('|').map(cell=>cell.trim()));
    for(const d of CONFIG_REGISTRY){
      const matches=rows.filter(r=>[r[3],r[4]].some(cell=>cell?.split(/[\s,();]+/).includes(d.key)));
      expect(matches,d.key).toHaveLength(1);const row=matches[0]!;
      expect(row[0],d.key).toBe(d.decision);expect(Number(row[2]),d.key).toBe(d.class);
      expect(d.approval,d.key).toBe(/^yes(?:$| \()/.test(row[5]!));
      expect(d.sensitive,d.key).toBe(row[4]!.includes('sensitive: audited reason required'));
      if(!d.sensitive)expect(row[4]).toContain('not sensitive');
    }
  });
});
describe('read-only D1 config',()=>{
  it('missing rows return defaults, with no writes or audit',async()=>{
    const before=await snapshot();
    expect(await readConfig(env.DB,'finance.overdue_grace_days')).toBe(7);
    expect(await readConfigs(env.DB,keys)).toEqual(defaults);expect(await snapshot()).toEqual(before);
  });
  it.each([
    ['deleted','8',at,7],['malformed','{',null,7],['null','null',null,7],['string','"8"',null,7],['bool','true',null,7],['array','[8]',null,7],['object','{"value":8}',null,7],['fraction','7.5',null,7],['unsafe','9007199254740992',null,7],['below min','-1',null,7],['above max','31',null,7],['min','0',null,0],['max','30',null,30],['valid','8',null,8]
  ] as const)('%s stored int resolves safely without writing',async(_label,raw,deleted,expected)=>{
    const key='finance.overdue_grace_days';await seed(key,raw,deleted);
    const before=await snapshot();expect(await readConfig(env.DB,key)).toBe(expected);expect(await readConfigs(env.DB,[key])).toEqual({[key]:expected});expect(await snapshot()).toEqual(before);
  });
  it('readConfigs uses one SELECT, ignores unrequested keys, deduplicates and handles mixed values',async()=>{
    await seed('finance.overdue_grace_days','9');await seed('finance.max_allocations','51');await seed('finance.future_skew_minutes','3',at);await seed('payment.request_reminder_hours','48');await seed('subscription.retry_key_retention_hours','12');
    const before=await snapshot(),real=env.DB,proxy=Object.create(real) as D1Database,sql:string[]=[];
    proxy.prepare=(query:string)=>{sql.push(query);return real.prepare(query);};
    proxy.batch=async()=>{throw new Error('config must not call batch');};
    const result=await readConfigs(proxy,['finance.overdue_grace_days','finance.max_allocations','finance.future_skew_minutes','payment.request_reminder_hours','academic.capacity_block_percent','finance.overdue_grace_days'] as const);
    expect(result).toEqual({'finance.overdue_grace_days':9,'finance.max_allocations':10,'finance.future_skew_minutes':5,'payment.request_reminder_hours':48,'academic.capacity_block_percent':100});
    expect(sql).toHaveLength(1);expect(sql[0]).toMatch(/^SELECT\b/i);
    expect(await readConfigs(proxy,[])).toEqual({});expect(sql).toHaveLength(1);expect(await snapshot()).toEqual(before);
  });
  it('database failures are not disguised as invalid stored data',async()=>{
    const proxy=Object.create(env.DB) as D1Database;proxy.prepare=()=>{throw new Error('fictional D1 failure');};
    await expect(readConfig(proxy,'finance.overdue_grace_days')).rejects.toThrow('fictional D1 failure');
  });
});
describe('shared value decoder, non-registered type fixtures only',()=>{
  const common={key:'general.fake_test',group:'general',sensitive:false,approval:false,class:2,decision:'Q1'} as const;
  const bool={...common,type:'bool',default:true} as const satisfies ConfigDefinition;
  const en={...common,type:'enum',options:['first','second'],default:'first'} as const satisfies ConfigDefinition;
  const list={...common,type:'string_list',default:['first']} as const satisfies ConfigDefinition;
  it('strict booleans, including false',()=>{
    expect(isConfigValue(bool,false)).toBe(true);expect(resolveConfigValue(bool,'false')).toBe(false);
    for(const raw of ['0','"false"','null','{'])expect(resolveConfigValue(bool,raw)).toBe(true);
  });
  it('enum values must be listed, not coerced',()=>{
    expect(resolveConfigValue(en,'"second"')).toBe('second');expect(isConfigValue(en,'unknown')).toBe(false);
    for(const raw of ['"unknown"','2','true','null'])expect(resolveConfigValue(en,raw)).toBe('first');
  });
  it('string lists preserve order and empty lists, reject nonstrings and copy defaults',()=>{
    expect(resolveConfigValue(list,'["second","first"]')).toEqual(['second','first']);expect(resolveConfigValue(list,'[]')).toEqual([]);
    for(const raw of ['[1]','["first",null]','"first"','{}','null'])expect(resolveConfigValue(list,raw)).toEqual(['first']);
    const fallback=resolveConfigValue(list,undefined);fallback.push('changed');expect(resolveConfigValue(list,null)).toEqual(['first']);
  });
});

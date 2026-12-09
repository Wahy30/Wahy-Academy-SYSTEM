// Step 4: pure builder, real Core Tx, D1 append-only guards and historical billing facts.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { CONFIG_REGISTRY } from '../src/config/registry';
import { readConfig } from '../src/config/read';
import { buildConfigChange, type ConfigChangeInput, type HistoryRow } from '../src/config/history';
import { stageConfigChange } from '../src/modules/core/settings-history';
import { def as core } from '../src/modules/core/module';
import { def as billing } from '../src/modules/billing/module';
import { createRequest, decide } from '../src/modules/billing/requests';
import { record, type Ctx } from '../src/modules/billing/service';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
import { STALE_WRITE_MESSAGE } from '../src/shared/messages';
import { createCard, resetFamilies } from './support/families-harness';

const table='settings_change_history',key='finance.max_allocations',at='2026-01-15T12:00:00.000Z',now=new Date(at),reason='Adjust allocation policy';
const names=['settings_history_no_update','settings_history_no_delete','settings_history_no_replace'];
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id,handler':'id')).all()).results;
async function triggers(list=names){
  const found=await Promise.all(list.map(name=>env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{name:string;sql:string}>()));
  if(found.some(t=>!t?.sql))throw new Error('missing append-only trigger');
  return found.map(t=>t!);
}
async function cleanup(){
  const original=await triggers([...names,'billing_request_allocation_no_delete','billing_request_no_delete']),deletes=original.filter(t=>t.name.endsWith('_no_delete'));
  await env.DB.batch([...deletes.map(t=>env.DB.prepare('DROP TRIGGER '+t.name)),...['payment_request_allocations','payment_requests','payment_allocations','invoice_lines','payments','invoices',table].map(t=>env.DB.prepare('DELETE FROM '+t)),...deletes.map(t=>env.DB.prepare(t.sql)),env.DB.prepare('DELETE FROM settings WHERE key IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(CONFIG_REGISTRY.map(d=>d.key)))]);
  expect(await triggers(original.map(t=>t.name))).toEqual(original);
}
beforeEach(async()=>{await cleanup();await resetFamilies();});afterEach(cleanup);
const input=(over:Partial<ConfigChangeInput>={}):ConfigChangeInput=>({id:ulid(),key,oldValue:10,newValue:2,actor:'user:u_admin',reason,now,...over});
const coreTx=()=>new TxImpl({db:env.DB,module:core,actor:'user:u_admin',userId:'u_admin',now:()=>now});
const changeInput=(newValue:unknown,id=ulid())=>({id,key,newValue,reason,now});
async function change(newValue:unknown,id=ulid()){const tx=coreTx(),h=await stageConfigChange(env.DB,tx,changeInput(newValue,id));expect(tx.pending).toBe(2);await tx.commit();return h;}
const snapshot=()=>Promise.all(['settings',table,'audit_log','events','event_handlers_done'].map(rows));
const financial=()=>Promise.all(['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','invoice_lines','subscriptions','families','stage_history','events','event_handlers_done'].map(rows));
const insert=(h:HistoryRow,replace=false)=>run('INSERT '+(replace?'OR REPLACE ':'')+'INTO settings_change_history(id,setting_key,old_value_json,new_value_json,changed_by,changed_at,reason,effective_from) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)',h.id,h.setting_key,h.old_value_json,h.new_value_json,h.changed_by,h.changed_at,h.reason,h.effective_from);
const audit=async(entity:string,id:string)=>(await env.DB.prepare('SELECT actor,action,before_json,after_json FROM audit_log WHERE entity=?1 AND entity_id=?2 ORDER BY id').bind(entity,id).all<{actor:string;action:string;before_json:string;after_json:string}>()).results;
function bad(over:Partial<ConfigChangeInput>,message:string){expect(()=>buildConfigChange(input(over))).toThrow(message);}
describe('pure configuration history builder',()=>{
  it('deterministically produces the row and matching audit values without mutation or implicit clock',()=>{
    const i=Object.freeze(input({reason:'  '+reason+'  '})),a=buildConfigChange(i),b=buildConfigChange(i);
    expect(a).toEqual(b);expect(i.reason).toBe('  '+reason+'  ');
    expect(a.historyRow).toEqual({id:i.id,setting_key:key,old_value_json:'10',new_value_json:'2',changed_by:'user:u_admin',changed_at:at,reason,effective_from:at});
    expect(a.auditEntry).toEqual({entity:table,entityId:i.id,action:'create',before:{setting_key:key,value:10},after:{setting_key:key,value:2,changed_by:'user:u_admin',changed_at:at,effective_from:at}});
  });
  // 7 ديسمبر 2026: finance.refunds_enabled مفتاح bool — الحدود (min/max) مالهاش معنى فيه، فالتست العام للـint
  // بيفضل على مفاتيح int، والـbool له تست مستقل تحت. (كان بيفترض إن كل مفتاح int وبقى أحمر لما المفتاح اتضاف.)
  const INT_DEFS=CONFIG_REGISTRY.filter(d=>d.type==='int');
  it.each(INT_DEFS)('validates registry type, bounds, and no-op for $key',async d=>{
    const base={key:d.key,oldValue:d.min,newValue:d.max};
    const h=buildConfigChange(input(base)).historyRow;expect(h.setting_key).toBe(d.key);expect(JSON.parse(h.new_value_json)).toBe(d.max);await insert(h);
    await insert(buildConfigChange(input({...base,oldValue:d.max,newValue:d.min})).historyRow);
    for(const v of [d.min-1,d.max+1,1.5,NaN,Infinity,2**53,String(d.max),true,null,[],{},undefined])bad({...base,newValue:v},'invalid config value');
    bad({...base,oldValue:d.max+1},'invalid config value');bad({...base,newValue:d.min},'config change has no effect');
    for(const over of [{new_value_json:String(d.max+1)},{old_value_json:String(d.min-1)},{new_value_json:'"2"'},{new_value_json:h.old_value_json}]){
      const before=await rows(table);await expect(insert({...h,id:ulid(),...over})).rejects.toThrow();expect(await rows(table)).toEqual(before);
    }
  });
  it('accepts a boolean setting and rejects numeric or string stand-ins',async()=>{
    const def=CONFIG_REGISTRY.find(d=>d.key==='finance.refunds_enabled')!;
    expect(def.type).toBe('bool');
    const base={key:def.key,oldValue:false,newValue:true};
    const h=buildConfigChange(input(base)).historyRow;
    expect(h.new_value_json).toBe('true');expect(h.old_value_json).toBe('false');
    await insert(h);
    await insert(buildConfigChange(input({...base,oldValue:true,newValue:false})).historyRow);
    for(const v of [0,1,'true','false','on',null,undefined,{},[]])bad({...base,newValue:v},'invalid config value');
    bad({...base,oldValue:true},'config change has no effect');
    const tx=coreTx(),staged=await stageConfigChange(env.DB,tx,{id:ulid(),key:def.key,newValue:true,reason,now});
    await tx.commit();
    expect(await readConfig(env.DB,def.key)).toBe(true);
    // rowid = insertion order. ORDER BY id (the rows() helper) is NOT insertion order:
    // ulid() appends 16 random chars, so two ids minted in the same millisecond sort arbitrarily.
    const history=await env.DB.prepare('SELECT new_value_json FROM '+table+' WHERE setting_key=?1 ORDER BY rowid').bind(def.key).all<{new_value_json:string}>();
    expect(history.results.map(r=>r.new_value_json)).toEqual(['true','false','true']);
    expect(staged.old_value_json).toBe('false');
  });
  it('rejects unregistered keys, missing/invalid reasons, nonhuman actors and invalid IDs/times',()=>{
    for(const k of ['','system_security.token','integrations.api_key','payment.idempotency_key','labels.stages.paid','__proto__'])bad({key:k},'unknown or non-editable config key');
    for(const v of [undefined,null,0,'',' \t\n ','a'.repeat(201),'a\0b','\ud800'])bad({reason:v},'config change reason required');
    expect(buildConfigChange(input({reason:'😀'.repeat(200)})).historyRow.reason).toBe('😀'.repeat(200));
    expect(buildConfigChange(input({reason:'x'})).historyRow.reason).toBe('x');
    for(const actor of ['service:t_fake','cron:daily','handler:core.example','user:','user: '] as const)bad({actor},'config change requires a human actor');
    bad({id:'bad'},'invalid config history id');bad({now:new Date(NaN)},'invalid config change time');
  });
});
describe('append-only history and Core transaction',()=>{
  it('all three DB guards block update, delete and replace',async()=>{
    const original=await triggers(),h=buildConfigChange(input()).historyRow;await insert(h);
    const before=await rows(table);
    await expect(run('UPDATE settings_change_history SET reason=?2 WHERE id=?1',h.id,'Rewritten reason')).rejects.toThrow(/settings_history_append_only/);
    await expect(run('DELETE FROM settings_change_history WHERE id=?1',h.id)).rejects.toThrow(/settings_history_append_only/);
    await expect(insert({...h,new_value_json:'3'},true)).rejects.toThrow(/settings_history_append_only/);
    await expect(insert(h)).rejects.toThrow(/settings_history_append_only/);
    expect(await rows(table)).toEqual(before);expect(await triggers()).toEqual(original);
    await cleanup();expect(await rows(table)).toEqual([]);expect(await triggers()).toEqual(original);
    await insert(h);await expect(run('DELETE FROM settings_change_history WHERE id=?1',h.id)).rejects.toThrow(/settings_history_append_only/);
  });
  it('database rejects arbitrary keys, invalid JSON, empty reason, nonhuman actors and scheduled effective dates',async()=>{
    const h=buildConfigChange(input()).historyRow;
    for(const over of [{setting_key:'integrations.api_key' as HistoryRow['setting_key']},{new_value_json:'{'},{new_value_json:'null'},{reason:''},{reason:'x'.repeat(201)},{changed_by:'service:t_fake' as const},{effective_from:'2026-01-16T12:00:00.000Z'},{changed_at:'bad'}]){
      await expect(insert({...h,...over})).rejects.toThrow();expect(await rows(table)).toEqual([]);
    }
    const cols=(await env.DB.prepare("PRAGMA table_info('settings_change_history')").all<{name:string}>()).results.map(c=>c.name);
    expect(cols).toEqual(['id','setting_key','old_value_json','new_value_json','changed_by','changed_at','reason','effective_from']);
    expect(core.tables).toContain(table);expect(billing.tables).not.toContain(table);
  });
  it('stages setting, history and both audit rows atomically; uses the effective default for invalid/deleted/missing values',async()=>{
    await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),key,'"bad"',at);
    const before=await snapshot(),tx=coreTx(),h=await stageConfigChange(env.DB,tx,changeInput(3));
    expect(h.old_value_json).toBe('10');expect(await snapshot()).toEqual(before);expect(tx.pending).toBe(2);
    await tx.commit();expect(await readConfig(env.DB,key)).toBe(3);expect(await rows(table)).toEqual([h]);
    const historyAudit=await audit(table,h.id);expect(historyAudit).toHaveLength(1);expect(historyAudit[0]).toMatchObject({actor:'user:u_admin',action:'create'});
    expect(JSON.parse(historyAudit[0]!.before_json)).toEqual({setting_key:key,value:10});
    expect(JSON.parse(historyAudit[0]!.after_json)).toEqual({setting_key:key,value:3,changed_by:'user:u_admin',changed_at:at,effective_from:at});
    const settingsAudit=(await audit('settings',key)).find(a=>JSON.parse(a.after_json).history_id===h.id)!;
    expect(JSON.parse(settingsAudit.before_json)).toEqual({value:10});expect(JSON.parse(settingsAudit.after_json)).toEqual({value:3,history_id:h.id});
    const second=await change(4);expect(second.old_value_json).toBe('3');
    await run('UPDATE settings SET deleted_at=?2 WHERE key=?1',key,at);const third=await change(5);expect(third.old_value_json).toBe('10');
    expect(await readConfig(env.DB,key)).toBe(5);
  });
  it('no-op and invalid changes do not stage writes; other modules cannot write the history table',async()=>{
    const before=await snapshot();
    for(const value of [10,51,'2']){const tx=coreTx();await expect(stageConfigChange(env.DB,tx,changeInput(value))).rejects.toMatchObject({code:'validation'});expect(tx.pending).toBe(0);}
    const tx=new TxImpl({db:env.DB,module:billing,actor:'user:u_admin'});
    expect(()=>tx.run('INSERT INTO settings_change_history(id) VALUES(?1)',[ulid()],{entity:table,entityId:'test',action:'create'})).toThrow(/cannot write table/);
    expect(await snapshot()).toEqual(before);
  });
  it('one change per transaction prevents two histories for the same observed value',async()=>{
    const before=await snapshot(),tx=coreTx(),h=await stageConfigChange(env.DB,tx,changeInput(3));
    await expect(stageConfigChange(env.DB,tx,changeInput(4))).rejects.toMatchObject({code:'conflict',message:'config change requires a fresh transaction'});
    expect(tx.pending).toBe(2);expect(await snapshot()).toEqual(before);await tx.commit();
    expect(await rows(table)).toEqual([h]);expect(await readConfig(env.DB,key)).toBe(3);
  });
  it('stale settings snapshot and duplicate history ID roll back setting and audit writes',async()=>{
    const first=await change(3),loser=coreTx();await stageConfigChange(env.DB,loser,changeInput(4));
    // Same timestamp, different effective value: only a full raw-state guard catches this.
    await change(5);const settled=await snapshot();
    await expect(loser.commit()).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(settled);
    const duplicate=coreTx();await stageConfigChange(env.DB,duplicate,changeInput(6,first.id));
    await expect(duplicate.commit()).rejects.toThrow(/settings_history_append_only/);expect(await snapshot()).toEqual(settled);
    expect(await readConfig(env.DB,key)).toBe(5);
  });
});
describe('settings changes do not rewrite recorded financial facts',()=>{
  it('real pending and confirmed requests, payment and invoice snapshots survive new allocation limit',async()=>{
    const sales:Principal={kind:'user',role:'sales',userId:'u_sales'},admin:Principal={kind:'user',role:'admin',userId:'u_admin'};
    function ctx(p:Principal):Ctx{
      if(p.kind!=='user')throw new Error('fixture requires human');
      return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:billing,actor:`user:${p.userId}`,now:()=>now})};
    }
    const f=(await createCard('+12125550180')).family.id,ids=[ulid(),ulid(),ulid()];
    await env.DB.batch(ids.map(id=>env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(id,f,at)));
    const body=(n:number)=>({family_id:f,amount:3,currency:'USD',paid_at:at,idempotency_key:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),allocations:ids.map(invoice_id=>({invoice_id,amount:1}))});
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // Create the pending fixture last: direct recording supersedes matching pending requests, but this test needs one still pending.
    const request=await createRequest(ctx(sales),body(2)),confirmed=await decide(ctx(admin),request.request_id,{decision:'confirm'}),direct=await record(ctx(admin),{...body(3),duplicate_ack:true}),pending=await createRequest(ctx(sales),body(1));
    expect(confirmed.status).toBe('confirmed');expect(await rows('payment_requests')).toHaveLength(2);expect(await rows('payments')).toHaveLength(2);expect(await rows('payment_allocations')).toHaveLength(6);
    const before=await financial(),h=await change(2);expect(h.old_value_json).toBe('10');expect(h.new_value_json).toBe('2');
    expect(await financial()).toEqual(before);
    expect(await createRequest(ctx(sales),body(1))).toEqual(pending);expect(await createRequest(ctx(sales),body(2))).toEqual((({ledger_warning:_w,...c})=>c)(confirmed));expect(await record(ctx(admin),body(3))).toEqual(direct);
    const settled=await snapshot();await expect(createRequest(ctx(sales),body(4))).rejects.toMatchObject({code:'validation',message:'expected 1–2 allocations'});
    await expect(record(ctx(admin),body(5))).rejects.toMatchObject({code:'validation',message:'expected 1–2 allocations'});
    await expect(decide(ctx(admin),pending.request_id,{decision:'confirm'})).rejects.toMatchObject({code:'conflict',message:'payment request allocations do not match amount'});
    expect(await snapshot()).toEqual(settled);expect(await financial()).toEqual(before);
  });
});

describe('Step 4 mutation hardening: independent commit guards and raw DB bounds',()=>{
  const stored=()=>env.DB.prepare('SELECT * FROM settings WHERE key=?1').bind(key).first<Record<string,unknown>>();
  // 7 ديسمبر 2026: رسالة التعارض بقت عربي في shared/messages.ts؛ التست بيقفل على المصدر نفسه مش على نص إنجليزي قديم.
  const stale={code:'conflict',message:STALE_WRITE_MESSAGE};
  it('two transactions stage against an absent setting; only the first can commit',async()=>{
    expect(await stored()).toBeNull();expect(await rows(table)).toEqual([]);
    const before=await snapshot(),winner=coreTx(),loser=coreTx();
    const first=await stageConfigChange(env.DB,winner,changeInput(3)),second=await stageConfigChange(env.DB,loser,changeInput(4));
    expect(first.old_value_json).toBe('10');expect(second.old_value_json).toBe('10');expect(second.id).not.toBe(first.id);
    expect(winner.pending).toBe(2);expect(loser.pending).toBe(2);expect(await snapshot()).toEqual(before);
    await winner.commit();expect(await readConfig(env.DB,key)).toBe(3);expect(await rows(table)).toEqual([first]);
    const settled=await snapshot();await expect(loser.commit()).rejects.toMatchObject(stale);
    expect(await snapshot()).toEqual(settled);expect(await readConfig(env.DB,key)).toBe(3);expect(await rows(table)).toEqual([first]);
    expect(await audit(table,second.id)).toEqual([]);expect(await audit(table,first.id)).toHaveLength(1);
  });
  it('real competing changes restore the same raw value but advance updated_at; stale writer must fail',async()=>{
    await change(3);const initial=await stored();expect(initial).toMatchObject({value_json:'3',updated_at:at,deleted_at:null});
    const loser=coreTx(),losingRow=await stageConfigChange(env.DB,loser,changeInput(4));
    expect(losingRow.old_value_json).toBe('3');expect(loser.pending).toBe(2);
    // ABA through the actual Core helper: the value, key, id and deleted_at are restored.
    // Only updated_at differs, so removing that predicate must make the loser commit.
    for(const [value,offset] of [[5,1000],[3,2000]] as const){
      const clock=new Date(now.getTime()+offset),tx=new TxImpl({db:env.DB,module:core,actor:'user:u_admin',userId:'u_admin',now:()=>clock});
      const h=await stageConfigChange(env.DB,tx,{...changeInput(value),now:clock});await tx.commit();
      expect(h.new_value_json).toBe(String(value));expect(await readConfig(env.DB,key)).toBe(value);
    }
    const restored=await stored();expect(restored).toEqual({...initial,updated_at:new Date(now.getTime()+2000).toISOString()});
    expect(await rows(table)).toHaveLength(3);const settled=await snapshot();
    await expect(loser.commit()).rejects.toMatchObject(stale);expect(await snapshot()).toEqual(settled);
    expect(await stored()).toEqual(restored);expect(await audit(table,losingRow.id)).toEqual([]);
  });
  it('raw reason length counts padding, even if trimmed reason is valid',async()=>{
    const h=buildConfigChange(input()).historyRow,allowed=' '+ 'x'.repeat(198)+' ',tooLong=' '+ 'x'.repeat(199)+' ';
    expect(Array.from(allowed)).toHaveLength(200);expect(Array.from(tooLong)).toHaveLength(201);expect(tooLong.trim()).toHaveLength(199);
    await insert({...h,reason:allowed});const before=await snapshot();
    await expect(insert({...h,id:ulid(),reason:tooLong})).rejects.toThrow(/CHECK constraint failed/i);
    expect(await snapshot()).toEqual(before);
  });
  it('raw history id enforces the complete uppercase ULID alphabet, length and first digit',async()=>{
    const h=buildConfigChange(input()).historyRow,valid='01ARZ3NDEKTSV4RRFFQ69G5FAV';
    await insert({...h,id:valid});const before=await snapshot();
    for(const id of [valid.slice(0,-1)+'v',...['I','L','O','U','!'].map(c=>valid.slice(0,-1)+c),'8'+valid.slice(1),valid.slice(0,-1),valid+'A']){
      await expect(insert({...h,id})).rejects.toThrow(/CHECK constraint failed/i);expect(await snapshot()).toEqual(before);
    }
  });
  it('raw finance.max_allocations old and new bounds independently reject 0 and 51; both endpoints are valid',async()=>{
    const h=buildConfigChange(input()).historyRow;
    await insert({...h,old_value_json:'1',new_value_json:'50'});
    await insert({...h,id:ulid(),old_value_json:'50',new_value_json:'1'});
    const before=await snapshot();
    for(const v of ['0','51'])for(const column of ['old_value_json','new_value_json'] as const){
      await expect(insert({...h,id:ulid(),[column]:v})).rejects.toThrow(/CHECK constraint failed/i);
      expect(await snapshot()).toEqual(before);
    }
  });
});

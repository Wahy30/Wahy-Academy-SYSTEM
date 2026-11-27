import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { evaluateWarning,warningConfig,WARNING_SETTINGS,type ChangeFact } from '../src/modules/assistant/reschedule-warning-policy';
import { evaluateRescheduleWarning,getRescheduleWarning,reviewRescheduleWarning } from '../src/modules/assistant/reschedule-warning-service';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
import { ctx,input,local,resetWarnings,rows,setting,time,NOW,markMerge,mergeHandler,eraseHandler } from './support/reschedule-warning-harness';
const W='family_reschedule_warnings';
const enable=()=>setting(WARNING_SETTINGS.enabled,true);
const evaluate=(at=NOW,key='demo_a',c=ctx(at))=>evaluateRescheduleWarning(local(),c,input(key));
const read=(at=NOW,key='demo_a')=>getRescheduleWarning(local(),ctx(at),input(key));
const history=()=>rows('SELECT * FROM '+W+' ORDER BY created_at,id');
const audit=()=>rows("SELECT * FROM audit_log WHERE entity='"+W+"' ORDER BY at,id");
const decision=(id:string,key='demo_a',expected_status='pending',d='reviewed')=>({...input(key),warning_id:id,expected_status,decision:d});
const close=(id:string,at=NOW,key='demo_a',expected='pending',d='reviewed')=>reviewRescheduleWarning(local(),ctx(at,'admin'),decision(id,key,expected,d));
const fact=(lessonKey:string,at:string,party:ChangeFact['party']='family',kind:ChangeFact['kind']='rescheduled'):ChangeFact=>({lessonKey:'demo_'+lessonKey,kind,party,at});
describe('reschedule warning — synthetic local pilot',()=>{
 beforeEach(resetWarnings,60000);
 it('RW-001 exact threshold, distinct lesson identity, boundaries, party and replacement exclusion',()=>{
  const t=time('2026-11-30'),a=fact('a',time('2026-10-31')),b=fact('b',time('2026-11-02'),'family','cancelled'),c=fact('c',t);
  expect(evaluateWarning([a,b],t,3,30,null)).toBe(false);
  expect(evaluateWarning([a,b,c],t,3,30,null)).toBe(true);
  expect(evaluateWarning([a,b,b,b],t,3,30,null)).toBe(false);
  expect(evaluateWarning([a,b,fact('replacement',t,null,'scheduled'),fact('teacher',t,'teacher'),fact('academy',t,'academy','cancelled')],t,3,30,null)).toBe(false);
  expect(evaluateWarning([a,b,fact('replacement',t)],t,3,30,null)).toBe(true);
  expect(evaluateWarning([{...a,at:'2026-10-31T11:59:59.999Z'},b,c],t,3,30,null)).toBe(false);
  expect(()=>evaluateWarning([a,b,{...c,at:'2026-11-30T12:00:00.001Z'}],t,3,30,null)).toThrow();
  expect(()=>evaluateWarning([a,{...a,party:'teacher'}],t,3,30,null)).toThrow();
  expect(()=>evaluateWarning([{...a,party:null}],t,3,30,null)).toThrow();
  expect(()=>evaluateWarning([{...a,at:'2026-02-30T12:00:00.000Z'}],t,3,30,null)).toThrow();
  expect(()=>evaluateWarning([a],t,0,30,null)).toThrow();
 });
 it('RW-002 enabled false, closed inputs, human role, local gate, valid configuration and fixture eligibility',async()=>{
  expect(WARNING_SETTINGS).toEqual({enabled:'assistant.reschedule_warning_enabled',threshold:'assistant.reschedule_warning_threshold',windowDays:'assistant.reschedule_warning_window_days'});
  expect(warningConfig({enabled:null,threshold:null,windowDays:null})).toEqual({enabled:false,threshold:3,windowDays:30});
  await expect(evaluate()).rejects.toMatchObject({code:'forbidden'});await enable();
  for(const role of ['sales','marketing','coordinator','teacher'] as const)await expect(evaluate(NOW,'demo_a',ctx(NOW,role))).rejects.toMatchObject({code:'forbidden'});
  for(const APP_ENV of ['staging','production'] as const)await expect(evaluateRescheduleWarning({APP_ENV,DB:env.DB},ctx(),input())).rejects.toMatchObject({code:'forbidden'});
  const c=ctx();await expect(evaluateRescheduleWarning(local(),{...c,auth:{principal:{kind:'service',tokenId:'fake_token',scopes:['reports.read']},permission:'reports.read',scope:'all'}},input())).rejects.toMatchObject({code:'forbidden'});
  await expect(evaluate(NOW,'demo_a',ctx(NOW,'owner','u_sales'))).rejects.toMatchObject({code:'forbidden'});
  for(const v of [{...input(),family_id:'rw_demo_a'},{...input(),signals:[]},input('real_family'),input('__proto__')])await expect(evaluateRescheduleWarning(local(),ctx(),v)).rejects.toMatchObject({code:'validation'});
  for(const [k,bad,good] of [[WARNING_SETTINGS.threshold,0,3],[WARNING_SETTINGS.threshold,21,3],[WARNING_SETTINGS.windowDays,91,30],[WARNING_SETTINGS.windowDays,2.5,30],[WARNING_SETTINGS.enabled,'true',true]] as const){
   await setting(k,bad);await expect(evaluate()).rejects.toMatchObject({code:'conflict'});await setting(k,good);
  }
  expect(await evaluate(NOW,'demo_inactive')).toEqual({outcome:'blocked',warning:null});expect(await history()).toHaveLength(0);
 });
 it('RW-003 two changes none, exactly three one, four and exact replay same warning, no side effects',async()=>{
  await enable();const names=['families','children','subscriptions','lessons','tasks','events','notification_queue','payments'],before=await Promise.all(names.map(t=>rows('SELECT * FROM '+t)));
  expect(await evaluate(time('2026-11-02'))).toEqual({outcome:'not_due',warning:null});
  const first=await evaluate();expect(first).toMatchObject({outcome:'pending',warning:{status:'pending',threshold:3,window_days:30,as_of:NOW}});
  expect(await evaluate(time('2026-11-04'))).toEqual(first);expect(await evaluate()).toEqual(first);expect(await read()).toEqual(first.warning);
  expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(1);
  expect(JSON.stringify(await audit())).not.toMatch(/reschedule_warning_(threshold|window_days|as_of)|demo_a[1-9]/);
  expect(await Promise.all(names.map(t=>rows('SELECT * FROM '+t)))).toEqual(before);
 });
 it('RW-004 new full monitoring window begins after human review, old facts never reused, new ID',async()=>{
  await enable();const first=(await evaluate()).warning!;
  const reviewAt=time('2026-11-04');expect(await close(first.id,reviewAt)).toMatchObject({status:'reviewed',reviewed_at:reviewAt});
  await expect(close(first.id,reviewAt)).rejects.toMatchObject({code:'conflict'});
  expect(await evaluate('2026-12-04T11:59:59.999Z')).toMatchObject({outcome:'not_due'});
  expect(await evaluate(time('2026-12-04'))).toMatchObject({outcome:'not_due'});
  expect(await evaluate(time('2026-12-06'))).toMatchObject({outcome:'not_due'});
  const second=(await evaluate(time('2026-12-07'))).warning!;expect(second.id).not.toBe(first.id);expect(second).toMatchObject({status:'pending',as_of:time('2026-12-07')});
  expect(await evaluate(time('2026-12-07'))).toMatchObject({warning:{id:second.id}});expect(await history()).toHaveLength(2);
  const a=fact('old',reviewAt),b=fact('new1',time('2026-11-05')),c=fact('new2',time('2026-11-06'));
  expect(evaluateWarning([a,b,c],time('2026-11-06'),3,2,reviewAt)).toBe(false);
  expect(evaluateWarning([a,b,c],time('2026-11-06'),2,2,reviewAt)).toBe(true);
  expect(evaluateWarning([a,b,c],time('2026-11-06'),2,3,reviewAt)).toBe(false);
 });
 it('RW-005 opt-out blocks new and hides existing, cancels on explicit local reevaluation; opt-in alone cannot rearm',async()=>{
  await enable();const first=(await evaluate()).warning!;
  await env.DB.prepare("UPDATE families SET contact_opt_out=1 WHERE id IN ('rw_demo_a','rw_demo_b')").run();
  await expect(read()).rejects.toMatchObject({code:'forbidden'});await expect(close(first.id)).rejects.toMatchObject({code:'forbidden'});
  expect(await evaluate()).toEqual({outcome:'blocked',warning:null});expect(await evaluate(NOW,'demo_b')).toEqual({outcome:'blocked',warning:null});
  expect(await history()).toMatchObject([{reschedule_warning_status:'cancelled'}]);
  await env.DB.prepare("UPDATE families SET contact_opt_out=0 WHERE id='rw_demo_a'").run();
  expect(await evaluate()).toEqual({outcome:'review_required',warning:null});
  await close(first.id,time('2026-11-04'),'demo_a','cancelled','dismissed');
  expect(await evaluate(time('2026-12-04'))).toMatchObject({outcome:'not_due'});
  expect((await evaluate(time('2026-12-07'))).warning!.id).not.toBe(first.id);
 });
 it('RW-006 simultaneous evaluate/review, setting and opt-out races leave atomic state',async()=>{
  await enable();const a=await Promise.allSettled([evaluate(),evaluate()]);expect(a.some(x=>x.status==='fulfilled')).toBe(true);
  expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(1);
  const id=(await read()).id,b=await Promise.allSettled([close(id),close(id,NOW,'demo_a','pending','dismissed')]);
  expect(b.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect(await audit()).toHaveLength(2);
  const c=ctx(),commit=c.tx.commit.bind(c.tx);c.tx.commit=async()=>{await setting(WARNING_SETTINGS.threshold,4);return commit();};
  await expect(evaluate(NOW,'demo_b',c)).rejects.toMatchObject({code:'conflict'});expect(await history()).toHaveLength(1);
  await setting(WARNING_SETTINGS.threshold,3);const d=ctx(),commit2=d.tx.commit.bind(d.tx);d.tx.commit=async()=>{await env.DB.prepare("UPDATE families SET contact_opt_out=1 WHERE id='rw_demo_b'").run();return commit2();};
  await expect(evaluate(NOW,'demo_b',d)).rejects.toMatchObject({code:'conflict'});expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(2);
 });
 it('RW-007 canonical merge collapses two pending warnings, multi-hop erasure clears evidence and guards restoration',async()=>{
  await enable();await evaluate();await evaluate(NOW,'demo_b');
  await markMerge('rw_demo_b','rw_demo_a');await expect(read()).rejects.toMatchObject({code:'conflict'});
  await mergeHandler('rw_demo_b','rw_demo_a');const r=await history();
  expect(r).toHaveLength(2);expect(r.every(x=>x.family_id==='rw_demo_a')).toBe(true);expect(r.filter(x=>x.reschedule_warning_status==='pending')).toHaveLength(1);expect(r.filter(x=>x.reschedule_warning_status==='superseded')).toHaveLength(1);
  const one=(await read()).id;expect((await read(NOW,'demo_b')).id).toBe(one);expect((await evaluate(NOW,'demo_b')).warning!.id).toBe(one);
  await markMerge('rw_demo_a','rw_demo_c');await mergeHandler('rw_demo_a','rw_demo_c');expect((await read(NOW,'demo_b')).id).toBe(one);
  await close(one,time('2026-11-04'),'demo_c');expect(await evaluate(time('2026-12-04'),'demo_c')).toMatchObject({outcome:'not_due'});
  expect(await evaluate(time('2026-12-07'),'demo_c')).toMatchObject({outcome:'pending'});
  await env.DB.prepare("UPDATE families SET anonymized_at=?1,contact_opt_out=1 WHERE id IN ('rw_demo_a','rw_demo_b','rw_demo_c')").bind(time('2026-12-08')).run();
  await eraseHandler('rw_demo_c',time('2026-12-08'));await eraseHandler('rw_demo_c',time('2026-12-08'));
  expect((await history()).every(x=>x.reschedule_warning_status==='erased'&&x.reschedule_warning_threshold===null&&x.reschedule_warning_window_days===null&&x.reschedule_warning_as_of===null)).toBe(true);
  await expect(read(time('2026-12-08'),'demo_b')).rejects.toMatchObject({code:'conflict'});
  await expect(env.DB.prepare('UPDATE '+W+' SET reschedule_warning_threshold=3').run()).rejects.toThrow(/family_anonymized/);
  await expect(env.DB.prepare('DELETE FROM '+W).run()).rejects.toThrow(/append-only/);
 });
 it('RW-008 direct schema and lineage race, replacement forbidden, classified columns',async()=>{
  await enable();const first=(await evaluate()).warning!;
  await expect(env.DB.prepare('INSERT OR REPLACE INTO '+W+' SELECT * FROM '+W).run()).rejects.toThrow(/append-only/);
  await expect(env.DB.prepare("UPDATE "+W+" SET family_id='rw_demo_b' WHERE id=?1").bind(first.id).run()).rejects.toThrow(/invalid merge/);
  await expect(env.DB.prepare('UPDATE '+W+' SET reschedule_warning_threshold=4').run()).rejects.toThrow(/immutable evidence/);
  const c=ctx(),commit=c.tx.commit.bind(c.tx);c.tx.commit=async()=>{await markMerge('rw_demo_b','rw_demo_a');return commit();};
  await expect(evaluate(NOW,'demo_b',c)).rejects.toMatchObject({code:'conflict'});
  const cols=await rows<{name:string}>("SELECT name FROM pragma_table_info('family_reschedule_warnings')"),p=PRIVACY_REGISTRY.family_reschedule_warnings!;
  expect(p.owner).toBe('assistant');expect([...p.other,...Object.keys(p.personal)].sort()).toEqual(cols.map(x=>x.name).sort());expect(await history()).toHaveLength(1);
 });
});

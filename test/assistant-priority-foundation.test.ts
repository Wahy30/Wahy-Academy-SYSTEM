import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { evaluatePriority } from '../src/modules/assistant/priority-engine';
import { DEFAULT_PRIORITY_POLICY,priorityPolicy,PRIORITY_SIGNALS } from '../src/modules/assistant/priority-policy';
import { priorityFixture } from '../src/modules/assistant/priority-fixtures';
import { resetFreshFamilyDb } from './support/fresh-family-db';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
const P=DEFAULT_PRIORITY_POLICY,AT='2026-11-27T12:00:00.000Z',VALID='2026-12-04T12:00:00.000Z',RETAIN='2027-02-25T12:00:00.000Z';
const result=(key:string)=>evaluatePriority({signals:priorityFixture(key).signals},P);
const insert="INSERT INTO assistant_priority_history(id,priority_fixture_key,priority_revision,priority_version,priority_engine_key,priority_policy_json,priority_outcome,priority_reason_key,priority_score,priority_value,priority_action,priority_status,priority_creator_id,priority_actor_id,priority_actor_role,priority_day,priority_valid_until,priority_retain_until,created_at,created_by,updated_at) VALUES(?1,?2,1,1,'priority_offline_v1',?3,?4,?5,?6,?7,'proposed',?8,'u_owner','u_owner','owner','2026-11-27',?9,?10,?11,'user:u_owner',?11)";
function seed(id:string,key:string){const r=result(key);return env.DB.prepare(insert).bind(id,key,JSON.stringify(P),r.outcome,r.reason,r.score,r.priority,r.outcome==='blocked'?'blocked':'pending',VALID,RETAIN,AT).run();}
describe('priority suggestion foundation',()=>{
 beforeEach(resetFreshFamilyDb,60000);
 it('PRI-001 exact default scores, threshold equality, clamping and canonical ordering',()=>{
  expect(result('demo_hot')).toEqual({outcome:'suggested',reason:'scored',score:100,priority:'hot'});
  expect(result('demo_warm')).toMatchObject({score:55,priority:'warm'});
  expect(result('demo_cold')).toMatchObject({score:10,priority:'cold'});
  expect(result('demo_declined')).toMatchObject({score:0,priority:'cold'});
  for(const [initial,priority] of [[25,'warm'],[60,'hot'],[24,'cold'],[59,'warm']] as const)expect(evaluatePriority({signals:['quick_response']},{...P,initial})).toMatchObject({score:initial+10,priority});
  expect(evaluatePriority({signals:['quick_response','price_inquiry']},P)).toEqual(result('demo_warm'));
 });
 it('PRI-002 contact block always wins, contradiction and missing signals never emit a score',()=>{
  for(const k of ['demo_optout','demo_refused'])expect(result(k)).toEqual({outcome:'blocked',reason:'contact_blocked',score:null,priority:null});
  for(const k of ['contact_opt_out','contact_refused'] as const)expect(evaluatePriority({signals:[...PRIORITY_SIGNALS.filter(x=>x!==k),k]},{...P,initial:100})).toEqual({outcome:'blocked',reason:'contact_blocked',score:null,priority:null});
  expect(result('demo_conflict')).toEqual({outcome:'manual_review',reason:'conflicting_signals',score:null,priority:null});
  expect(result('demo_empty')).toEqual({outcome:'manual_review',reason:'insufficient_signals',score:null,priority:null});
  expect(evaluatePriority({signals:['quick_response','followup_unanswered']},P)).toMatchObject({outcome:'manual_review',priority:null});
 });
 it('PRI-003 strict closed keys, bounded integer weights and ordered thresholds',()=>{
  for(const input of [null,[],{signals:['unknown']},{signals:['quick_response','quick_response']},{signals:[,]},{signals:['quick_response'],text:'fake'},{signals:'quick_response'}])expect(()=>evaluatePriority(input,P)).toThrow();
  for(const v of [{...P,hot:35},{...P,warm:0},{...P,initial:1.5},{...P,weights:{...P.weights,price_inquiry:-1}},{...P,weights:{...P.weights,price_objection:0}},{...P,weights:{...P.weights,price_inquiry:101}},{...P,weights:{...P.weights,contact_opt_out:100}}])expect(()=>priorityPolicy(v)).toThrow();
  expect(()=>priorityFixture('fake_family_id')).toThrow();expect(()=>priorityFixture('__proto__')).toThrow();
 });
 it('PRI-004 append-only schema and hard blocked/manual review shape',async()=>{
  await seed('a','demo_hot');await seed('b','demo_optout');await seed('c','demo_conflict');
  for(const sql of ["UPDATE assistant_priority_history SET priority_value='cold'","DELETE FROM assistant_priority_history","INSERT OR REPLACE INTO assistant_priority_history SELECT * FROM assistant_priority_history"])await expect(env.DB.prepare(sql).run()).rejects.toThrow(/append-only/);
  await expect(env.DB.prepare(insert).bind('d','demo_refused',JSON.stringify(P),'suggested','scored',100,'hot','pending',VALID,RETAIN,AT).run()).rejects.toThrow();
  await expect(env.DB.prepare(insert).bind('e','demo_empty',JSON.stringify(P),'suggested','scored',100,'hot','pending',VALID,RETAIN,AT).run()).rejects.toThrow();
  const cols=(await env.DB.prepare("SELECT name FROM pragma_table_info('assistant_priority_history')").all<{name:string}>()).results.map(x=>x.name);
  expect([...PRIVACY_REGISTRY.assistant_priority_history!.other].sort()).toEqual(cols.sort());
  expect(cols.some(x=>/family_id|child_id|teacher_id|notes|message|phone|email/.test(x))).toBe(false);
 });
});

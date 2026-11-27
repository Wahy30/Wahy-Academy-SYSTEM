import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { protectWeeklyCounts,overlapsWeek,COUNT_KEYS } from '../src/modules/assistant/weekly-summary-policy';
import { weeklyFixture } from '../src/modules/assistant/weekly-summary-fixtures';
import { renderWeeklySummary } from '../src/modules/assistant/weekly-summary-engine';
import { resetFreshFamilyDb } from './support/fresh-family-db';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
const AT='2026-11-27T12:00:00.000Z',END='2027-02-25T12:00:00.000Z';
const fixtureSql="INSERT INTO assistant_weekly_fixtures(id,weekly_start,weekly_end,weekly_catalog_key,created_at,created_by,updated_at) VALUES(?1,?2,?3,'weekly_demo_v1',?4,'user:u_owner',?4)";
const releaseSql="INSERT INTO assistant_weekly_release_ledger(id,weekly_start,weekly_floor,weekly_new,weekly_qualified,weekly_booked,weekly_attended,weekly_subscribed,weekly_stopped,created_at,created_by,updated_at) VALUES(?1,?2,20,120,100,80,60,40,NULL,?3,'user:u_owner',?3)";
const historySql="INSERT INTO assistant_weekly_summary_history(id,weekly_start,weekly_revision,weekly_version,weekly_language,weekly_action,weekly_status,weekly_creator_id,weekly_actor_id,weekly_actor_role,weekly_day,weekly_expires_at,created_at,created_by,updated_at) VALUES('h1','2026-11-02',1,1,'en','proposed','pending','u_owner','u_owner','owner','2026-11-27',?1,?2,'user:u_owner',?2)";
async function seed(){await env.DB.batch([env.DB.prepare(fixtureSql).bind('f1','2026-11-02','2026-11-09',AT),env.DB.prepare(releaseSql).bind('r1','2026-11-02',AT),env.DB.prepare(historySql).bind(END,AT)]);}
describe('weekly summary foundation',()=>{
 beforeEach(resetFreshFamilyDb,60000);
 it('WS-001 exact integer cumulative counts; 19/20/21 boundary and zero',()=>{
  const a=weeklyFixture('2026-11-02').atoms;
  expect(protectWeeklyCounts(a,20)).toEqual({weekly_new:120,weekly_qualified:100,weekly_booked:80,weekly_attended:60,weekly_subscribed:40,weekly_stopped:null});
  expect(protectWeeklyCounts({...a,new_only:21,stopped:21},20)).toMatchObject({weekly_new:121,weekly_stopped:21});
  for(const n of [0,19]){const c=protectWeeklyCounts({...a,new_only:n,stopped:20},20);expect(COUNT_KEYS.slice(0,5).every(k=>c[k]===null)).toBe(true);expect(c.weekly_stopped).toBe(20);}
  expect(protectWeeklyCounts(a,21)).toEqual(Object.fromEntries(COUNT_KEYS.map(k=>[k,null])));
 });
 it('WS-002 every complementary atom is guarded, no hidden numbers or free text in rendered bilingual summary',()=>{
  const a=weeklyFixture('2026-11-02').atoms;
  for(const key of ['new_only','qualified_only','booked_only','attended_only','subscribed'] as const){
   const c=protectWeeklyCounts({...a,[key]:19},20);
   expect(Object.values(c)).toEqual([null,null,null,null,null,null]);
   for(const l of ['ar','en'] as const)expect(renderWeeklySummary(c,l)).not.toMatch(/\d/);
  }
  expect(renderWeeklySummary(protectWeeklyCounts(a,20),'en')).toContain('New families: 120');
  expect(renderWeeklySummary(protectWeeklyCounts(a,20),'ar')).toContain('محجوب للخصوصية');
 });
 it('WS-003 strict finite bounded integer and fixture catalog',()=>{
  const a=weeklyFixture('2026-11-02').atoms;
  for(const n of [-1,1.5,NaN,Infinity,100001,'20'])expect(()=>protectWeeklyCounts({...a,new_only:n},20)).toThrow();
  for(const n of [0,19,20.5,10001,NaN])expect(()=>protectWeeklyCounts(a,n)).toThrow();
  expect(()=>protectWeeklyCounts({...a,notes:'fake'},20)).toThrow();expect(()=>weeklyFixture('2026-11-03')).toThrow();
  expect(overlapsWeek(weeklyFixture('2026-11-02'),weeklyFixture('2026-11-08'))).toBe(true);
  expect(overlapsWeek(weeklyFixture('2026-11-02'),weeklyFixture('2026-11-09'))).toBe(false);
 });
 it('WS-004 append-only tables reject update/delete/replace; complementary shape enforced',async()=>{
  await seed();
  for(const t of ['assistant_weekly_fixtures','assistant_weekly_release_ledger','assistant_weekly_summary_history']){
   await expect(env.DB.prepare('UPDATE '+t+' SET deleted_at=?1').bind(AT).run()).rejects.toThrow(/append-only/);
   await expect(env.DB.prepare('DELETE FROM '+t).run()).rejects.toThrow(/append-only/);
   await expect(env.DB.prepare('INSERT OR REPLACE INTO '+t+' SELECT * FROM '+t).run()).rejects.toThrow(/append-only/);
   const cols=(await env.DB.prepare('SELECT name FROM pragma_table_info(?1)').bind(t).all<{name:string}>()).results.map(x=>x.name);
   expect([...PRIVACY_REGISTRY[t]!.other].sort()).toEqual(cols.sort());
  }
  await env.DB.prepare(fixtureSql).bind('f2','2026-11-09','2026-11-16',AT).run();
  await expect(env.DB.prepare(releaseSql.replace('120,100,80,60,40,NULL','120,101,80,60,40,NULL')).bind('r2','2026-11-09',AT).run()).rejects.toThrow();
  await expect(env.DB.prepare(releaseSql.replace('120,100,80,60,40,NULL','120,NULL,80,60,40,NULL')).bind('r2','2026-11-09',AT).run()).rejects.toThrow();
  await env.DB.prepare(fixtureSql).bind('f3','2026-11-08','2026-11-15',AT).run();
  await expect(env.DB.prepare(releaseSql).bind('r3','2026-11-08',AT).run()).rejects.toThrow(/overlapping release/);
 });
});

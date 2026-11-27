import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { renderDraft,SIGNALS,LANGUAGES,STYLES } from '../src/modules/assistant/draft-engine';
import { resetFreshFamilyDb } from './support/fresh-family-db';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
const AT='2026-11-27T12:00:00.000Z',END='2027-02-25T12:00:00.000Z',ID='00000000-0000-4000-8000-000000000001';
const insert="INSERT INTO assistant_draft_history(id,assistant_draft_id,assistant_revision,assistant_version,assistant_action,assistant_status,assistant_engine_key,assistant_signal_key,assistant_language_key,assistant_style_key,assistant_creator_id,assistant_actor_id,assistant_actor_role,assistant_day,assistant_expires_at,created_at,created_by,updated_at) VALUES('event1',?1,1,1,'proposed','pending','offline_v1','followup_no_reply','en','standard','u_sales','u_sales','sales','2026-11-27',?2,?3,'user:u_sales',?3)";
describe('offline assistant foundation',()=>{
 beforeEach(resetFreshFamilyDb,60000);
 it('ASD-001 deterministic closed bilingual template catalog',()=>{
  for(const signal of SIGNALS)for(const language of LANGUAGES)for(const style of STYLES){const k={signal,language,style},r=renderDraft(k);expect(r).toEqual(renderDraft(k));expect(r).toMatchObject({engine:'offline_v1',...k});expect(r.text.length).toBeGreaterThan(10);}
  expect(renderDraft({signal:'trial_followup',language:'ar',style:'short'}).text).toMatch(/[\u0600-\u06ff]/);
  expect(renderDraft({signal:'trial_followup',language:'en',style:'short'}).text).toMatch(/^Assalamu/);
 });
 it('ASD-002 rejects arbitrary input, free text and unknown keys',()=>{
  const k={signal:'followup_no_reply',language:'en',style:'standard'};
  for(const v of [null,[],{...k,text:'fake free text'},{...k,child_id:'fake'},{...k,signal:'__proto__'},{...k,language:'fr'},{...k,style:'other'},Object.create(k),{...k,get signal(){throw Error('not evaluated');}}])expect(()=>renderDraft(v)).toThrow();
 });
 it('ASD-003 schema append-only including replacement, fixed keys and no subject fields',async()=>{
  await env.DB.prepare(insert).bind(ID,END,AT).run();
  for(const sql of ["UPDATE assistant_draft_history SET assistant_status='approved'","DELETE FROM assistant_draft_history",insert.replace('INSERT INTO','INSERT OR REPLACE INTO'),insert.replace("'event1'","'event2'")]){
   const stmt=env.DB.prepare(sql);await expect((sql.includes('?1')?stmt.bind(ID,END,AT):stmt).run()).rejects.toThrow(/append-only/);
  }
  const cols=(await env.DB.prepare("SELECT name FROM pragma_table_info('assistant_draft_history')").all<{name:string}>()).results.map(x=>x.name);
  expect(cols.some(k=>/family_id|child_id|teacher_id|phone|email|text|notes/.test(k))).toBe(false);
  expect([...PRIVACY_REGISTRY.assistant_draft_history!.other].sort()).toEqual(cols.sort());
  await expect(env.DB.prepare(insert.replace("'event1'","'event3'").replace("'en'","'fr'")).bind('00000000-0000-4000-8000-000000000002',END,AT).run()).rejects.toThrow();
 });
});

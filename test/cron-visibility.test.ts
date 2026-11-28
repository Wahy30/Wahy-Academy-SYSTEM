// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { ModuleImpl } from '../src/contracts/module';
import { module as core } from '../src/modules/core/module';
import { buildRuntime } from '../src/worker/registry';
import { CRON_DAILY, CRON_EVERY_5_MIN, cronHeartbeatKey, handleScheduled } from '../src/worker/cron';
import { cairoToday } from '../src/shared/time';
import { ulid } from '../src/shared/ulid';
import { call, count } from './support/harness';

const path = '/api/system/health-check', prefix = 'cron_stale:every5m:';
const clock = (hours: number) => new Date(Date.now() - hours * 3600000);
const alertCount = () => count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key LIKE 'cron_stale:every5m:%'");
const legacy = async (name: 'every5m' | 'daily', at: Date, result: unknown) => {
  const stamp = at.toISOString();
  await env.DB.prepare('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at').bind(ulid(),cronHeartbeatKey(name),JSON.stringify({at:stamp,result}),stamp).run();
};
const legacySuccess = {outbox:{done:0},jobs:{done:0},hooks:{failed:[]},outbox_failed:false};
function runtime() {
  let fail = false;
  const probe: ModuleImpl = {def:{name:'cronProbe',routes:[],tables:[],emits:[],handles:{}},api:{},every5m:{async check(){if(fail)throw Error('fictional hook error');}}};
  return {rt:buildRuntime([core,probe]), fail:()=>{fail=true;}};
}
describe('cron visibility through the registered health route',()=>{
  it('owner and admin read fresh attempt, result and duration; an old daily run does not create a two-hour alert',async()=>{
    const {rt}=runtime(),fresh=clock(0.01),daily=clock(20);
    await handleScheduled(CRON_DAILY,env,rt,daily);
    await handleScheduled(CRON_EVERY_5_MIN,env,rt,fresh);
    for(const role of ['owner','admin'] as const){
      const res=await call(rt,'POST',path,{role});expect(res.status).toBe(200);
      const body=await res.json<{cron:{every5m:{duration_ms:number};daily:{duration_ms:number}}}>();
      expect(body.cron).toMatchObject({every5m:{at:fresh.toISOString(),last_success_at:fresh.toISOString(),result:'success',duration_ms:expect.any(Number)},daily:{at:daily.toISOString(),last_success_at:daily.toISOString(),result:'success',duration_ms:expect.any(Number)}});
      expect(body.cron.every5m.duration_ms).toBeGreaterThanOrEqual(0);expect(body.cron.daily.duration_ms).toBeGreaterThanOrEqual(0);
    }
    expect(await alertCount()).toBe(0);
  });
  it('a recent failed attempt keeps the old successful run; repeated authorized checks dedupe task and audit',async()=>{
    const {rt,fail}=runtime(),old=clock(3),recent=clock(0.01);
    await handleScheduled(CRON_EVERY_5_MIN,env,rt,old);fail();
    await handleScheduled(CRON_EVERY_5_MIN,env,rt,recent);
    const first=await call(rt,'POST',path,{role:'admin'});expect(first.status).toBe(200);
    const body=await first.json<{db:{wrote:string};cron:unknown}>(),key=prefix+cairoToday(new Date(body.db.wrote));
    expect(body.cron).toMatchObject({every5m:{at:recent.toISOString(),last_success_at:old.toISOString(),result:'failed',duration_ms:expect.any(Number),failed_hooks:['cronProbe.check']}});
    const task=await env.DB.prepare('SELECT id,scope,type_key FROM tasks WHERE dedupe_key=?1').bind(key).first<{id:string;scope:string;type_key:string}>();
    expect(task).toMatchObject({scope:'system',type_key:'system_alert'});
    const repeat=await call(rt,'POST',path,{role:'owner'});expect(repeat.status).toBe(200);
    expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1',key)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND entity_id=?1 AND action='create'",task!.id)).toBe(1);
  });
  it('legacy stale success is recognized, while anonymous and other roles cannot trigger its alert',async()=>{
    const {rt}=runtime(),old=clock(3);await legacy('every5m',old,legacySuccess);
    const anonymous=await SELF.fetch('https://example.com'+path,{method:'POST',headers:{Origin:'https://example.com'}});expect(anonymous.status).toBe(401);
    for(const role of ['sales','marketing','teacher','coordinator'] as const)expect((await call(rt,'POST',path,{role})).status).toBe(403);
    expect(await alertCount()).toBe(0);
    const res=await call(rt,'POST',path,{role:'owner'});expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({cron:{every5m:{at:old.toISOString(),last_success_at:old.toISOString(),result:'success',duration_ms:null}}});
    expect(await alertCount()).toBe(1);
  });
  it('a failed first run has no invented success timestamp or stale-success alert',async()=>{
    const {rt,fail}=runtime();fail();await handleScheduled(CRON_EVERY_5_MIN,env,rt,clock(3));
    const res=await call(rt,'POST',path,{role:'admin'});expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({cron:{every5m:{last_success_at:null,result:'failed'}}});expect(await alertCount()).toBe(0);
  });
  it('a late older attempt cannot overwrite the newer attempt or move last success backwards',async()=>{
    const {rt}=runtime(),newer=clock(0.01),older=clock(3);
    await handleScheduled(CRON_EVERY_5_MIN,env,rt,newer);await handleScheduled(CRON_EVERY_5_MIN,env,rt,older);
    const res=await call(rt,'POST',path,{role:'admin'});expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({cron:{every5m:{at:newer.toISOString(),last_success_at:newer.toISOString(),result:'success'}}});expect(await alertCount()).toBe(0);
  });
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { module as tasks } from '../src/modules/tasks/module';
// ٨ ديسمبر ٢٠٢٦: نفس سبب tasks-followup — `tasks` بتعلن append على `system_notifications` اللي مالكها `core`،
// فبناء الـruntime بـ[tasks] لوحده كان بيرمي RegistrationError والملف ماكانش بيحمّل.
import { module as core } from '../src/modules/core/module';
import { createTask } from '../src/modules/tasks/service';
import { checkCronHealth } from '../src/modules/core/service';
import { buildRuntime } from '../src/worker/registry';
import { CRON_DAILY, CRON_EVERY_5_MIN, cronHeartbeatKey, handleScheduled, runDaily } from '../src/worker/cron';
import { TxImpl } from '../src/worker/tx';
import { addDays, CAIRO_TZ, cairoToday, zonedToUtc } from '../src/shared/time';
import { ulid } from '../src/shared/ulid';
import { call, count } from './support/harness';
import { frt, resetFamilies } from './support/families-harness';

const rt = buildRuntime([core, tasks]), emptyRt = buildRuntime([]);
const WA_PREFIX = 'wa_business_open:', ASSIGNEE_KEY = 'tasks.system_alert_assignee_id';
const HOUR = 3600000;
const base = new Date('2026-11-25T03:00:00.000Z');
const plus = (at: Date, ms: number) => new Date(at.getTime() + ms);
const dayAt = (date: string) => zonedToUtc(date, '05:00', CAIRO_TZ);
const waCount = () => count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key GLOB 'wa_business_open:*'");
const auditCount = (id: string, action: string) => count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND entity_id=?1 AND action=?2", id, action);
const alertCount = (key: string) => count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1', key);

type ReminderRow = {id:string; scope:string; family_id:string|null; teacher_id:string|null; subscription_id:string|null; type_key:string; title:string; status:string; assignee_id:string; version:number; updated_at:string; dedupe_key:string};

async function reminder(at: Date) {
  return env.DB.prepare('SELECT id,scope,family_id,teacher_id,subscription_id,type_key,title,status,assignee_id,version,updated_at,dedupe_key FROM tasks WHERE dedupe_key=?1')
    .bind(WA_PREFIX + cairoToday(at)).first<ReminderRow>();
}
async function daily(at: Date) {
  const result = await runDaily(env, rt, at);
  expect(result.failed).toEqual([]);
}
async function putSetting(key: string, value: unknown) {
  const at = base.toISOString();
  await env.DB.prepare('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL')
    .bind(ulid(), key, JSON.stringify(value), at).run();
}
function taskTx(at: Date) {
  return new TxImpl({db:env.DB,module:tasks.def,actor:'cron:daily',now:()=>at});
}
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare('DELETE FROM settings WHERE key IN (?1,?2,?3)').bind(cronHeartbeatKey('every5m'),cronHeartbeatKey('daily'),ASSIGNEE_KEY).run();
});

describe('T11-05: WhatsApp Business reminder', () => {
  it('registers the reminder in the daily task module', () => {
    expect(rt.daily.some(h => h.key === 'tasks.whatsappBusinessReminder')).toBe(true);
  });
  it('creates the first reminder without family references and without duplicate audit', async () => {
    await daily(base); await daily(base);
    const row = await reminder(base);
    expect(row).toMatchObject({scope:'system',family_id:null,teacher_id:null,subscription_id:null,type_key:'system_alert',status:'open',assignee_id:'role:admin'});
    expect(row!.title).toContain('واتساب بيزنس');
    expect(await waCount()).toBe(1);
    expect(await auditCount(row!.id,'create')).toBe(1);
  });
  it('uses the existing configured system-alert assignee', async () => {
    await putSetting(ASSIGNEE_KEY,'u_admin');
    await daily(base);
    expect(await reminder(base)).toMatchObject({assignee_id:'u_admin'});
  });
  it('does not create additional reminders while one remains open', async () => {
    await daily(base);
    await daily(plus(base,14*24*HOUR));
    await daily(plus(base,60*24*HOUR));
    expect(await waCount()).toBe(1);
    expect(await reminder(base)).toMatchObject({status:'open'});
  });
  it('starts a new cycle from actual completion and preserves idempotent completion', async () => {
    const firstAt = plus(new Date(),-24*HOUR);
    await daily(firstAt);
    const first = (await reminder(firstAt))!;
    const request = {expected_version:first.version,idempotency_key:crypto.randomUUID()};
    const path = '/api/tasks/'+first.id+'/complete';
    // ٩ ديسمبر ٢٠٢٦: مسار الإغلاق بقى على قراءة المهام، والمبيعات مش شايفة مهمة النظام أصلًا ← نفس 404 بتاع القراءة.
    expect((await call(frt,'POST',path,{role:'sales',body:request})).status).toBe(404);
    expect((await call(frt,'POST',path,{role:'admin',body:request})).status).toBe(200);
    const completed = (await reminder(firstAt))!;
    expect(completed.status).toBe('done');
    expect((await call(frt,'POST',path,{role:'admin',body:request})).status).toBe(200);
    expect(await reminder(firstAt)).toMatchObject({updated_at:completed.updated_at,status:'done'});
    expect(await auditCount(first.id,'complete')).toBe(1);
    const openedDay = cairoToday(new Date(completed.updated_at));
    await daily(dayAt(addDays(openedDay,13)));
    expect(await waCount()).toBe(1);
    const next = dayAt(addDays(openedDay,14));
    await daily(next); await daily(next);
    expect(await waCount()).toBe(2);
    expect(await reminder(next)).toMatchObject({status:'open',scope:'system'});
  });
  it('uses Cairo calendar days across daylight-saving changes', async () => {
    const opened = dayAt('2026-10-20');
    await daily(opened);
    await env.DB.prepare("UPDATE tasks SET status='done',updated_at=?2 WHERE dedupe_key=?1")
      .bind(WA_PREFIX+cairoToday(opened),opened.toISOString()).run();
    await daily(dayAt('2026-11-02'));
    expect(await waCount()).toBe(1);
    await daily(dayAt('2026-11-03'));
    expect(await waCount()).toBe(2);
  });
  it('does not treat a cancelled reminder as acknowledgement', async () => {
    await daily(base);
    await env.DB.prepare("UPDATE tasks SET status='cancelled' WHERE dedupe_key=?1").bind(WA_PREFIX+cairoToday(base)).run();
    await daily(base);
    expect(await waCount()).toBe(1);
    const next = dayAt(addDays(cairoToday(base),1));
    await daily(next);
    expect(await reminder(next)).toMatchObject({status:'open'});
    expect(await waCount()).toBe(2);
  });
  it('uses the existing transaction fence to prevent concurrent duplicate tasks and audits', async () => {
    const hook = tasks.daily!.whatsappBusinessReminder!;
    const a = taskTx(base), b = taskTx(base), today = cairoToday(base);
    await hook({env,tx:a,now:base,today});
    await hook({env,tx:b,now:base,today});
    await a.commit();
    await expect(b.commit()).rejects.toMatchObject({code:'conflict'});
    const row = (await reminder(base))!;
    expect(await waCount()).toBe(1);
    expect(await auditCount(row.id,'create')).toBe(1);
  });
});

describe('T11-05: Cron cross-watchdog', () => {
  it('daily Cron detects a stale every5m success using the existing two-hour policy', async () => {
    await handleScheduled(CRON_EVERY_5_MIN,env,emptyRt,base);
    const boundary = plus(base,2*HOUR), stale = plus(boundary,1);
    const key = 'cron_stale:every5m:'+cairoToday(stale);
    await handleScheduled(CRON_DAILY,env,emptyRt,boundary);
    expect(await alertCount(key)).toBe(0);
    await handleScheduled(CRON_DAILY,env,emptyRt,stale);
    expect(await alertCount(key)).toBe(1);
    const row = await env.DB.prepare('SELECT id,scope,family_id,type_key,assignee_id FROM tasks WHERE dedupe_key=?1').bind(key).first<{id:string}>();
    expect(row).toMatchObject({scope:'system',family_id:null,type_key:'system_alert',assignee_id:'role:admin'});
    await handleScheduled(CRON_DAILY,env,emptyRt,stale);
    await checkCronHealth(env.DB,stale,'user:u_admin');
    expect(await alertCount(key)).toBe(1);
    expect(await auditCount(row!.id,'create')).toBe(1);
  });
  it('every5m detects a stale daily Cron only after 26 hours', async () => {
    await handleScheduled(CRON_DAILY,env,emptyRt,base);
    const boundary = plus(base,26*HOUR), stale = plus(boundary,1);
    const key = 'cron_stale:daily:'+cairoToday(stale);
    await handleScheduled(CRON_EVERY_5_MIN,env,emptyRt,boundary);
    expect(await alertCount(key)).toBe(0);
    await handleScheduled(CRON_EVERY_5_MIN,env,emptyRt,stale);
    expect(await alertCount(key)).toBe(1);
    await handleScheduled(CRON_EVERY_5_MIN,env,emptyRt,stale);
    await checkCronHealth(env.DB,stale,'user:u_admin');
    expect(await alertCount(key)).toBe(1);
  });
  it('does not invent stale-success alerts for absent or failed-first-run heartbeats', async () => {
    await handleScheduled(CRON_DAILY,env,emptyRt,base);
    expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key GLOB 'cron_stale:*'")).toBe(0);
    await putSetting(cronHeartbeatKey('every5m'),{at:base.toISOString(),status:'failed',result:null,last_success_at:null});
    await handleScheduled(CRON_DAILY,env,emptyRt,plus(base,3*HOUR));
    expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key GLOB 'cron_stale:*'")).toBe(0);
  });
  it('uses last successful execution, not a more recent failed attempt', async () => {
    await putSetting(cronHeartbeatKey('every5m'),{at:plus(base,3*HOUR).toISOString(),status:'failed',last_success_at:base.toISOString(),result:null});
    const now = plus(base,3*HOUR+1000);
    await handleScheduled(CRON_DAILY,env,emptyRt,now);
    expect(await alertCount('cron_stale:every5m:'+cairoToday(now))).toBe(1);
  });
  it('does not create a new stale alert after the monitored Cron recovers', async () => {
    await handleScheduled(CRON_DAILY,env,emptyRt,base);
    await handleScheduled(CRON_EVERY_5_MIN,env,emptyRt,plus(base,27*HOUR));
    expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key GLOB 'cron_stale:daily:*'")).toBe(1);
    const recovered = plus(base,48*HOUR);
    await handleScheduled(CRON_DAILY,env,emptyRt,recovered);
    await handleScheduled(CRON_EVERY_5_MIN,env,emptyRt,plus(recovered,5*60000));
    expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key GLOB 'cron_stale:daily:*'")).toBe(1);
  });
});

describe('T11-05: internal task scope acceptance', () => {
  it('rejects a family task without family_id at the database boundary', async () => {
    const tx = taskTx(base), id = ulid(), key = 'scope-test:'+id;
    expect(await createTask(env.DB,tx,{scope:'family',typeKey:'next_step',dueAt:base.toISOString(),assigneeId:'u_admin',dedupeKey:key},base)).toBe(true);
    await expect(tx.commit()).rejects.toThrow();
    expect(await alertCount(key)).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND after_json LIKE ?1",'%'+key+'%')).toBe(0);
  });
  it('accepts a system task without family_id through the existing internal service', async () => {
    const tx = taskTx(base), key = 'scope-test:'+ulid();
    expect(await createTask(env.DB,tx,{scope:'system',typeKey:'system_alert',dueAt:base.toISOString(),assigneeId:null,dedupeKey:key},base)).toBe(true);
    await tx.commit();
    expect(await env.DB.prepare('SELECT scope,family_id FROM tasks WHERE dedupe_key=?1').bind(key).first()).toEqual({scope:'system',family_id:null});
  });
});

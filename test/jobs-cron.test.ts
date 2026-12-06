import { createExecutionContext, createScheduledController, env, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ModuleImpl } from '../src/contracts/module';
import { JOB_LEASE_MS, MAX_JOB_ATTEMPTS, runJobs } from '../src/worker/jobs';
import { CRON_DAILY, CRON_EVERY_5_MIN, cronHeartbeatKey, handleScheduled } from '../src/worker/cron';
import { TxImpl } from '../src/worker/tx';
import { localDate } from '../src/shared/time';
import worker from '../src/worker/index';
import { call, count, listenerControl, resetTables, testRuntime } from './support/harness';
import { ulid } from '../src/shared/ulid';

const seen: string[] = [];
const batcher: ModuleImpl = {
  def: { name: 'batcher', routes: [], tables: ['demo_rows'], emits: [], handles: {} },
  api: {},
  jobs: {
    // بيكتب ٢٥٠ صف على دفعات ١٠٠
    'batcher.fill': async (job, ctx) => {
      const total = (job.payload as { total: number }).total;
      const from = Number(job.cursor ?? 0);
      const to = Math.min(from + 100, total);
      for (let i = from; i < to; i++) {
        ctx.tx.run('INSERT INTO demo_rows (id, n) VALUES (?1, ?2)', [ulid(), i], { entity: 'demo_rows', entityId: String(i), action: 'create' });
      }
      return { cursor: String(to), done: to >= total, processed: to - from };
    },
    'batcher.broken': async () => {
      throw new Error('kaput');
    },
  },
  daily: {
    async mark({ today }) {
      seen.push(today);
    },
  },
};
const rt = testRuntime([batcher]);
const tick = (i: number) => new Date(Date.UTC(2026, 10, 25, 0, 0, 0) + i * JOB_LEASE_MS + 1000);

async function enqueue(type: string, payload: unknown) {
  const tx = new TxImpl({ db: env.DB, module: batcher.def, actor: 'cron:test' });
  const id = tx.enqueueJob(type, payload);
  await tx.commit();
  return id;
}

describe('مهمة ١ — jobs runner: الشغل التقيل دفعات', () => {
  beforeEach(async () => {
    await resetTables();
    await env.DB.exec('CREATE TABLE IF NOT EXISTS demo_rows (id TEXT PRIMARY KEY, n INTEGER NOT NULL)');
    await env.DB.exec('DELETE FROM demo_rows');
  });

  it('٢٥٠ صف بدفعات ١٠٠ ← ٣ تشغيلات Cron ← done، ومفيش صف اتكرر', async () => {
    const id = await enqueue('batcher.fill', { total: 250 });
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'jobs' AND entity_id = ?1", id)).toBe(1);
    await runJobs(env, rt, tick(1));
    expect(await count('SELECT COUNT(*) AS n FROM demo_rows')).toBe(100);
    await runJobs(env, rt, tick(2));
    await runJobs(env, rt, tick(3));
    await runJobs(env, rt, tick(4)); // done ← مبيتلمش تاني
    expect(await count('SELECT COUNT(*) AS n FROM demo_rows')).toBe(250);
    expect(await count('SELECT COUNT(DISTINCT n) AS n FROM demo_rows')).toBe(250);
    const j = await env.DB.prepare('SELECT status, progress, cursor FROM jobs WHERE id = ?1').bind(id).first();
    expect(j).toEqual({ status: 'done', progress: 250, cursor: '250' });
  });

  it('الـ lease بيمنع تشغيلتين على نفس الـ job في نفس الفترة', async () => {
    await enqueue('batcher.fill', { total: 250 });
    const t = tick(1);
    await Promise.all([runJobs(env, rt, t), runJobs(env, rt, t)]);
    expect(await count('SELECT COUNT(*) AS n FROM demo_rows')).toBe(100);
  });

  it('job بيفشل ← ٥ محاولات ← failed + مهمة تنبيه مرة واحدة', async () => {
    const id = await enqueue('batcher.broken', null);
    for (let i = 1; i <= MAX_JOB_ATTEMPTS + 2; i++) await runJobs(env, rt, tick(i));
    const j = await env.DB.prepare('SELECT status, attempts, error FROM jobs WHERE id = ?1').bind(id).first();
    expect(j).toEqual({ status: 'failed', attempts: MAX_JOB_ATTEMPTS, error: 'kaput' });
    expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key = ?1 AND scope = 'system'", `job_failed:${id}`)).toBe(1);
  });

  it('الـ isolate مات والـ lease انتهى ← بيتحسب محاولة، وبعد MAX بيفشل بتنبيه بدل ما يقفل الطابور', async () => {
    const past = new Date(Date.UTC(2026, 10, 24)).toISOString();
    const claim = (id: string, attempts: number) => env.DB.prepare(
      "UPDATE jobs SET status='running', attempts=?2, locked_until=?3, updated_at=?3 WHERE id=?1").bind(id, attempts, past).run();
    const last = await enqueue('batcher.fill', { total: 250 });
    const fresh = await enqueue('batcher.fill', { total: 10 });
    const waiting = await enqueue('batcher.fill', { total: 10 });
    await claim(last, MAX_JOB_ATTEMPTS - 1);
    await claim(fresh, 0);
    // maxBatches = 0: الـ reaper بس، من غير تشغيل أي job — نفس اللي بيحصل في أول كل tick.
    await runJobs(env, rt, tick(1), 0);
    expect(await env.DB.prepare('SELECT status, attempts, error FROM jobs WHERE id = ?1').bind(last).first())
      .toEqual({ status: 'failed', attempts: MAX_JOB_ATTEMPTS, error: 'job lease expired (timeout)' });
    expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key = ?1', `job_failed:${last}`)).toBe(1);
    expect(await env.DB.prepare('SELECT status, attempts, error FROM jobs WHERE id = ?1').bind(fresh).first())
      .toEqual({ status: 'running', attempts: 1, error: 'job lease expired (timeout)' });
    // الـ job اللي مستني مكانش ملموس، والطابور مشي
    expect(await env.DB.prepare('SELECT status, attempts FROM jobs WHERE id = ?1').bind(waiting).first()).toEqual({ status: 'queued', attempts: 0 });
    await runJobs(env, rt, tick(2), 2);
    expect(await env.DB.prepare('SELECT status FROM jobs WHERE id = ?1').bind(waiting).first()).toEqual({ status: 'done' });
  });

  it('a malformed stored payload fails safely without stopping later jobs in the same tick',async()=>{
    const bad=await enqueue('batcher.fill',{total:10}),good=await enqueue('batcher.fill',{total:3});
    await env.DB.prepare("UPDATE jobs SET payload_json=?,created_at=? WHERE id=?").bind('{fixture invalid','2026-11-24T00:00:00.000Z',bad).run();
    const summary=await runJobs(env,rt,tick(1));expect(summary.failed).toBe(1);expect(summary.done).toBe(1);
    expect(await env.DB.prepare('SELECT status,error,locked_until FROM jobs WHERE id=?').bind(bad).first()).toEqual({status:'failed',error:'invalid job payload',locked_until:null});
    expect(await count('SELECT COUNT(*) AS n FROM demo_rows')).toBe(3);expect(await env.DB.prepare('SELECT status FROM jobs WHERE id=?').bind(good).first()).toEqual({status:'done'});
    expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?",`job_failed:${bad}`)).toBe(1);
  });
  it('an unexpected exception outside a job retry path does not stop later jobs in the same tick',async()=>{
    const broken=await enqueue('fixture.registry.throws',null),good=await enqueue('batcher.fill',{total:3});
    await env.DB.prepare('UPDATE jobs SET created_at=? WHERE id=?').bind('2026-11-24T00:00:00.000Z',broken).run();
    const jobs=rt.jobs,get=jobs.get.bind(jobs);
    jobs.get=((type:string)=>{if(type==='fixture.registry.throws')throw new Error('fixture registry failure');return get(type);}) as typeof jobs.get;
    try{const summary=await runJobs(env,rt,tick(1));expect(summary.error).toBe(1);expect(summary.done).toBe(1);}finally{jobs.get=get;}
    expect(await env.DB.prepare('SELECT status FROM jobs WHERE id=?').bind(good).first()).toEqual({status:'done'});
    expect(await count('SELECT COUNT(*) AS n FROM demo_rows')).toBe(3);
  });
  it('نوع job مش متسجل ← failed فورًا + تنبيه', async () => {
    const id = await enqueue('nobody.handles.this', null);
    await runJobs(env, rt, tick(1));
    expect(await env.DB.prepare('SELECT status FROM jobs WHERE id = ?1').bind(id).first()).toEqual({ status: 'failed' });
    expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key = ?1', `job_failed:${id}`)).toBe(1);
  });
});

describe('مهمة ١ — الـ Cron الاتنين', () => {
  beforeEach(resetTables);

  it('كل ٥ دقايق: بيلم الأحداث المعلقة ويكمل الـ jobs ويسجل آخر تشغيل', async () => {
    listenerControl.alwaysFail = true;
    const tx = new TxImpl({ db: env.DB, module: { name: 'demo', tables: [], emits: ['family.created'] }, actor: 'cron:test' });
    const eventId = tx.emit('family.created', { familyId: 'f1' });
    await tx.commit(); // مفيش onCommitted ← الحدث pending
    listenerControl.alwaysFail = false;
    const now = new Date('2026-11-25T10:05:00Z');
    const r = await handleScheduled(CRON_EVERY_5_MIN, env, rt, now);
    expect(r.outbox!.done).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM demo_effects WHERE event_id = ?1', eventId)).toBe(1);
    const hb = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?1').bind(cronHeartbeatKey('every5m')).first<{ value_json: string }>();
    expect(JSON.parse(hb!.value_json).at).toBe(now.toISOString());
  });

  it('اليومي (03:00 UTC): بيشغل شغل الوحدات بتاريخ القاهرة', async () => {
    seen.length = 0;
    // 22:30 UTC يوم ٢٤ = 00:30 القاهرة يوم ٢٥ (شتاء UTC+2)
    await handleScheduled(CRON_DAILY, env, rt, new Date('2026-11-24T22:30:00Z'));
    expect(seen).toEqual(['2026-11-25']);
    expect(await count('SELECT COUNT(*) AS n FROM settings WHERE key = ?1', cronHeartbeatKey('daily'))).toBe(1);
  });

  it('شغل يومي بيفشل ← مهمة تنبيه مرة واحدة في اليوم', async () => {
    const bad: ModuleImpl = { def: { name: 'bad', routes: [], tables: [], emits: [], handles: {} }, api: {}, daily: { async x() { throw new Error('nope'); } } };
    const rt2 = testRuntime([bad]);
    const now = new Date('2026-11-25T03:00:00Z');
    await handleScheduled(CRON_DAILY, env, rt2, now);
    await handleScheduled(CRON_DAILY, env, rt2, now);
    expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key = ?1', 'cron_daily_failed:bad.x:2026-11-25')).toBe(1);
  });

  it('cron مش معروف بيترفض', async () => {
    await expect(handleScheduled('* * * * *', env, rt)).rejects.toThrow(/unknown cron/);
  });

  it('الـ Worker نفسه بيستقبل scheduled()', async () => {
    const controller = createScheduledController({ scheduledTime: new Date('2026-11-25T10:10:00Z'), cron: CRON_EVERY_5_MIN });
    const ctx = createExecutionContext();
    await worker.scheduled(controller, env, ctx);
    await waitOnExecutionContext(ctx);
    const hb = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?1').bind(cronHeartbeatKey('every5m')).first<{ value_json: string }>();
    expect(JSON.parse(hb!.value_json).at).toBe('2026-11-25T10:10:00.000Z');
  });

  it('«اليوم» بتوقيت القاهرة حوالين نص الليل والتوقيت الصيفي', () => {
    expect(localDate(new Date('2026-11-24T21:59:00Z'))).toBe('2026-11-24'); // 23:59 القاهرة
    expect(localDate(new Date('2026-11-24T22:00:00Z'))).toBe('2026-11-25'); // 00:00 القاهرة
    expect(localDate(new Date('2026-07-01T21:30:00Z'))).toBe('2026-07-02'); // صيفي UTC+3: 00:30
    expect(localDate(new Date('2026-07-01T20:30:00Z'))).toBe('2026-07-01'); // 23:30
  });
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('an outbox query failure leaves jobs and hooks running, alerts and reports heartbeat diagnostics', async () => {
  await resetTables(); await env.DB.exec('CREATE TABLE IF NOT EXISTS demo_rows (id TEXT PRIMARY KEY, n INTEGER NOT NULL)'); await env.DB.exec('DELETE FROM demo_rows');
  const id=await enqueue('batcher.fill',{total:1}), now=new Date(Date.now()-60_000);
  let ran=0;
  const extra:ModuleImpl={def:{name:'cronProbe',routes:[],tables:[],emits:[],handles:{}},api:{},every5m:{async bad(){throw Error('fake hook failure');},async good(){ran++;}},daily:{async bad(){throw Error('fake daily failure');}}};
  const rt2=testRuntime([batcher,extra]), real=env.DB, proxy=Object.create(real) as D1Database;
  proxy.prepare=(sql:string)=>{if(sql.includes('SELECT id FROM events')&&sql.includes('attempts <'))throw Error('fake outbox query failure');return real.prepare(sql);};
  proxy.batch=real.batch.bind(real);
  const result=await handleScheduled(CRON_EVERY_5_MIN,{...env,DB:proxy},rt2,now);
  expect(result).toMatchObject({outbox:null,outbox_failed:true,outbox_alert_failed:false,jobs:{done:1},hooks:{failed:expect.arrayContaining(['cronProbe.bad'])}});
  expect(ran).toBe(1); expect(await count('SELECT COUNT(*) AS n FROM demo_rows')).toBe(1);
  expect(await env.DB.prepare('SELECT status FROM jobs WHERE id=?1').bind(id).first()).toEqual({status:'done'});
  expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1','cron_outbox_failed:'+now.toISOString().slice(0,13))).toBe(1);
  await handleScheduled(CRON_EVERY_5_MIN,{...env,DB:proxy},rt2,now);
  expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1','cron_outbox_failed:'+now.toISOString().slice(0,13))).toBe(1);
  await handleScheduled(CRON_DAILY,env,rt2,now);
  const res=await call(rt2,'POST','/api/system/health-check',{role:'admin'}); expect(res.status).toBe(200);
  const body=await res.json<{cron:{every5m:{age_seconds:number};daily:{age_seconds:number}}}>();
  expect(body).toMatchObject({cron:{every5m:{at:now.toISOString(),outbox_failed:true,failed_hooks:expect.arrayContaining(['cronProbe.bad'])},daily:{at:now.toISOString(),failed_hooks:expect.arrayContaining(['cronProbe.bad'])}}});
  expect(body.cron.every5m.age_seconds).toBeGreaterThanOrEqual(60); expect(body.cron.daily.age_seconds).toBeGreaterThanOrEqual(60);
},120000);

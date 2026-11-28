// نقطة المراجعة ٢: handler/job/daily ميقدرش يعمل commit بنفسه — الـ dispatcher هو الوحيد.
// قبل الإصلاح: commit من جوه الـ handler بيكتب الأثر من غير علامة event_handlers_done ← الإعادة بتكرره.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ModuleImpl } from '../src/contracts/module';
import { runOutbox } from '../src/worker/outbox';
import { runJobs } from '../src/worker/jobs';
import { handleScheduled, CRON_DAILY } from '../src/worker/cron';
import { TxImpl } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
import { count, resetTables, testRuntime } from './support/harness';

const committer: ModuleImpl = {
  def: { name: 'committer', routes: [], tables: ['demo_rows'], emits: [], handles: { 'family.updated': 'onUpdated' } },
  api: {},
  handlers: {
    async onUpdated(event, ctx) {
      ctx.tx.run('INSERT INTO demo_rows (id, n) VALUES (?1, 1)', [ulid()], { entity: 'demo_rows', entityId: event.id, action: 'create' });
      await (ctx.tx as unknown as { commit(): Promise<unknown> }).commit();
    },
  },
  jobs: {
    async 'committer.job'(_job, ctx) {
      ctx.tx.run('INSERT INTO demo_rows (id, n) VALUES (?1, 2)', [ulid()], { entity: 'demo_rows', entityId: 'j', action: 'create' });
      await (ctx.tx as unknown as { commit(): Promise<unknown> }).commit();
      return { cursor: '1', done: true, processed: 1 };
    },
  },
  daily: {
    async d(ctx) {
      ctx.tx.run('INSERT INTO demo_rows (id, n) VALUES (?1, 3)', [ulid()], { entity: 'demo_rows', entityId: 'd', action: 'create' });
      await (ctx.tx as unknown as { commit(): Promise<unknown> }).commit();
    },
  },
};
const rt = testRuntime([committer]);
const at = (i: number) => new Date(Date.UTC(2026, 10, 25) + i * 10 * 60_000);

describe('مراجعة ٢ — Tx الـ handler/job/daily ممنوع يعمل commit', () => {
  beforeEach(async () => {
    await resetTables();
    await env.DB.exec('CREATE TABLE IF NOT EXISTS demo_rows (id TEXT PRIMARY KEY, n INTEGER NOT NULL)');
    await env.DB.exec('DELETE FROM demo_rows');
  });

  it('handler بيعمل commit ← خطأ واضح، والأثر عمره ما يتكرر مع الإعادة', async () => {
    const tx = new TxImpl({ db: env.DB, module: { name: 'demo', tables: [], emits: ['family.updated'] }, actor: 'cron:test' });
    const id = tx.emit('family.updated', { familyId: 'f1', fields: [] });
    await tx.commit();
    for (const i of [1, 2, 3, 5, 9, 10]) await runOutbox(env, rt, at(i));
    expect(await count('SELECT COUNT(*) AS n FROM demo_rows WHERE n = 1')).toBe(0);
    const ev = await env.DB.prepare('SELECT status, attempts, last_error FROM events WHERE id = ?1').bind(id).first<{ status: string; attempts: number; last_error: string }>();
    expect(ev).toMatchObject({status:'failed', attempts:5});
    expect(ev!.last_error).toMatch(/commit\(\) is owned by the dispatcher/);
  });

  it('job بيعمل commit ← خطأ، ومفيش أثر من غير تقدم الـ cursor', async () => {
    const tx = new TxImpl({ db: env.DB, module: committer.def, actor: 'cron:test' });
    tx.enqueueJob('committer.job');
    await tx.commit();
    for (let i = 1; i <= 6; i++) await runJobs(env, rt, at(i));
    expect(await count('SELECT COUNT(*) AS n FROM demo_rows WHERE n = 2')).toBe(0);
  });

  it('daily hook بيعمل commit ← خطأ ومهمة تنبيه، ومفيش أثر', async () => {
    await handleScheduled(CRON_DAILY, env, rt, new Date('2026-11-25T03:00:00Z'));
    expect(await count('SELECT COUNT(*) AS n FROM demo_rows WHERE n = 3')).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key = 'cron_daily_failed:committer.d:2026-11-25'")).toBe(1);
  });
});

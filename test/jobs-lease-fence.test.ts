// AUD-011b-B3f: normal single-worker run unchanged; stale worker's failure path is fenced too.
// Fictional isolated table, no financial or personal data.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { ModuleImpl } from '../src/contracts/module';
import { buildRuntime } from '../src/worker/registry';
import { JOB_LEASE_MS, runJobBatch } from '../src/worker/jobs';
import { TxImpl } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';

const t0 = new Date('2026-02-01T12:00:00.000Z');
const state = (id: string) =>
  env.DB.prepare('SELECT status,cursor,progress,locked_until,lease_token,attempts,error FROM jobs WHERE id=?1').bind(id).first();

describe('jobs lease fence (B3f)', () => {
  it('single worker: pages advance, effects commit, lease cleared', async () => {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS demo_b3f_single (id TEXT PRIMARY KEY,job_id TEXT NOT NULL,n INTEGER NOT NULL)').run();
    const mod: ModuleImpl = { def: { name: 'b3fSingle', tables: ['demo_b3f_single'], routes: [], emits: [], handles: {} }, api: {}, jobs: {
      'b3fSingle.page': async (job, ctx) => {
        const to = Number(job.cursor ?? 0) + 1;
        ctx.tx.run('INSERT INTO demo_b3f_single(id,job_id,n) VALUES(?1,?2,?3)', [ulid(), job.id, to], { entity: 'demo_b3f_single', entityId: job.id, action: 'create', after: { n: to } });
        return { cursor: String(to), done: to === 2, processed: 1 };
      },
    } };
    const rt = buildRuntime([mod]);
    const tx = new TxImpl({ db: env.DB, module: mod.def, actor: 'cron:test', now: () => t0 });
    const id = tx.enqueueJob('b3fSingle.page', {}); await tx.commit();
    expect(await runJobBatch(env, rt, id, t0)).toBe('advanced');
    expect(await runJobBatch(env, rt, id, new Date(t0.getTime() + 1000))).toBe('done');
    expect(await state(id)).toMatchObject({ status: 'done', cursor: '2', progress: 2, locked_until: null, lease_token: null, attempts: 0, error: null });
    expect((await env.DB.prepare('SELECT n FROM demo_b3f_single WHERE job_id=?1 ORDER BY n').bind(id).all()).results).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it('stale worker that throws after losing its lease is a no-op (no attempts/error/status)', async () => {
    let id = '', winner: unknown;
    const staleAt = t0, winnerAt = new Date(t0.getTime() + JOB_LEASE_MS + 1000);
    const mod: ModuleImpl = { def: { name: 'b3fFail', tables: [], routes: [], emits: [], handles: {} }, api: {}, jobs: {
      'b3fFail.page': async (job, ctx) => {
        if (ctx.now.getTime() === staleAt.getTime()) {
          expect(await runJobBatch(env, rt, id, winnerAt)).toBe('advanced');
          winner = await state(id);
          throw new Error('stale worker blew up');
        }
        return { cursor: String(Number(job.cursor ?? 0) + 1), done: false, processed: 1 };
      },
    } };
    const rt = buildRuntime([mod]);
    const tx = new TxImpl({ db: env.DB, module: mod.def, actor: 'cron:test', now: () => t0 });
    id = tx.enqueueJob('b3fFail.page', {}); await tx.commit();
    expect(await runJobBatch(env, rt, id, staleAt)).toBe('lost-lease');
    expect(winner).toMatchObject({ status: 'running', cursor: '1', progress: 1, attempts: 0, error: null });
    expect(await state(id)).toEqual(winner);
  });
});

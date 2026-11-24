// الـ Cron الاتنين بس (CLAUDE.md §٥) — بتوقيت UTC.
import type { Env } from './env';
import type { Runtime } from './registry';
import { runOutbox } from './outbox';
import { runJobs } from './jobs';
import { TxImpl } from './tx';
import { systemAlertStatements } from './alerts';
import { localDate } from '../shared/time';
import { ulid } from '../shared/ulid';

/** outbox + jobs + تذكيرات قريبة. */
export const CRON_EVERY_5_MIN = '*/5 * * * *';
/** ٥ الفجر بتوقيت القاهرة شتاءً: مهام اليوم، توليد الحصص، daily_stats، النسخ الاحتياطي. */
export const CRON_DAILY = '0 3 * * *';

/** آخر تشغيل لكل Cron — عشان «Cron مشتغلش» (مهمة ١١) و«صحة السيستم» (مهمة ١٠). */
export const cronHeartbeatKey = (name: 'every5m' | 'daily') => `system.cron.last_run.${name}`;

// استثناء audit موثّق (شوف tx.ts): bookkeeping للبنية التحتية، ٢٨٨ مرة في اليوم.
async function heartbeat(env: Env, name: 'every5m' | 'daily', now: Date, result: unknown) {
  const at = now.toISOString();
  await env.DB.prepare(
    `INSERT INTO settings (id, key, value_json, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?4)
     ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  )
    .bind(ulid(), cronHeartbeatKey(name), JSON.stringify({ at, result }), at, `cron:${name}`)
    .run();
}

export async function runDaily(env: Env, rt: Runtime, now: Date) {
  const today = localDate(now);
  const failed: string[] = [];
  for (const h of rt.daily) {
    const tx = new TxImpl({ db: env.DB, module: h.module.def, actor: `cron:daily`, now: () => now, runtimeCommitOnly: true });
    try {
      await h.fn({ env, tx, now, today });
      await tx.commitByRuntime();
    } catch (e) {
      failed.push(h.key);
      await env.DB.batch(
        systemAlertStatements(env.DB, {
          dedupeKey: `cron_daily_failed:${h.key}:${today}`,
          title: `شغل الـ Cron اليومي فشل: ${h.key} — ${String((e as Error)?.message ?? e).slice(0, 200)}`,
          actor: 'cron:daily',
          now,
        }),
      );
    }
  }
  return { today, hooks: rt.daily.length, failed };
}

export async function handleScheduled(cron: string, env: Env, rt: Runtime, now: Date = new Date()) {
  if (cron === CRON_EVERY_5_MIN) {
    const outbox = await runOutbox(env, rt, now);
    const jobs = await runJobs(env, rt, now);
    await heartbeat(env, 'every5m', now, { outbox, jobs });
    return { outbox, jobs };
  }
  if (cron === CRON_DAILY) {
    const daily = await runDaily(env, rt, now);
    await heartbeat(env, 'daily', now, daily);
    return { daily };
  }
  throw new Error(`unknown cron "${cron}"`);
}

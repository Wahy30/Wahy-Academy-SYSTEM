// Jobs runner (CLAUDE.md §٥ «CPU»): الشغل التقيل بيتقسم دفعات صغيرة، والـ Cron بيكمل دفعة كل مرة.
// أثر الدفعة + تقدم الـ cursor بيتكتبوا في نفس الـ batch — الدفعة متتعملش مرتين لو التشغيلة اتقطعت.
import type { Env } from './env';
import type { JobRecord } from '../contracts/module';
import type { Runtime } from './registry';
import { TxImpl } from './tx';
import { systemAlertStatements } from './alerts';

export const MAX_JOB_ATTEMPTS = 5;
/** الـ lease = فترة الـ Cron، عشان تشغيلتين ميمسكوش نفس الـ job. */
export const JOB_LEASE_MS = 5 * 60 * 1000;
/** أقصى عدد دفعات في تشغيلة Cron واحدة. */
export const JOBS_PER_TICK = 5;

interface JobRow {
  id: string;
  type: string;
  payload_json: string | null;
  cursor: string | null;
  progress: number;
  attempts: number;
}

export type JobTickResult = 'advanced' | 'done' | 'error' | 'failed' | 'skipped';

export async function runJobBatch(env: Env, rt: Runtime, jobId: string, now: Date = new Date()): Promise<JobTickResult> {
  const db = env.DB;
  const nowIso = now.toISOString();
  const lease = new Date(now.getTime() + JOB_LEASE_MS).toISOString();
  const row = await db
    .prepare(
      `UPDATE jobs SET status = 'running', locked_until = ?2, updated_at = ?3
       WHERE id = ?1 AND status IN ('queued', 'running') AND (locked_until IS NULL OR locked_until <= ?3)
       RETURNING id, type, payload_json, cursor, progress, attempts`,
    )
    .bind(jobId, lease, nowIso)
    .first<JobRow>();
  if (!row) return 'skipped';

  const reg = rt.jobs.get(row.type);
  const job: JobRecord = {
    id: row.id,
    type: row.type,
    cursor: row.cursor,
    payload: row.payload_json ? JSON.parse(row.payload_json) : null,
    progress: row.progress,
    attempts: row.attempts,
  };

  try {
    if (!reg) throw new Error(`unknown job type "${row.type}"`);
    const tx = new TxImpl({ db, module: reg.module.def, actor: `job:${row.type}`, now: () => now, runtimeCommitOnly: true });
    const res = await reg.fn(job, { env, tx, now });
    tx.addInfra(
      db
        .prepare(
          `UPDATE jobs SET cursor = ?2, status = ?3, progress = progress + ?4, attempts = 0, error = NULL,
             locked_until = NULL, updated_at = ?5 WHERE id = ?1`,
        )
        .bind(row.id, res.cursor, res.done ? 'done' : 'running', res.processed ?? 0, nowIso),
    );
    await tx.commitByRuntime();
    return res.done ? 'done' : 'advanced';
  } catch (e) {
    const attempts = row.attempts + 1;
    const final = attempts >= MAX_JOB_ATTEMPTS || !reg;
    const update = db
      .prepare(`UPDATE jobs SET attempts = ?2, error = ?3, status = ?4, locked_until = NULL, updated_at = ?5 WHERE id = ?1`)
      .bind(row.id, attempts, String((e as Error)?.message ?? e).slice(0, 2000), final ? 'failed' : 'running', nowIso);
    if (!final) {
      await update.run();
      return 'error';
    }
    await db.batch([
      update,
      ...systemAlertStatements(db, {
        dedupeKey: `job_failed:${row.id}`,
        title: `Job فشل نهائي: ${row.type} (${row.id})`,
        actor: 'cron:jobs',
        now,
      }),
    ]);
    return 'failed';
  }
}

export async function runJobs(env: Env, rt: Runtime, now: Date = new Date(), maxBatches = JOBS_PER_TICK) {
  const rows = await env.DB.prepare(
    `SELECT id FROM jobs WHERE status IN ('queued', 'running') AND (locked_until IS NULL OR locked_until <= ?1)
     ORDER BY created_at LIMIT ?2`,
  )
    .bind(now.toISOString(), maxBatches)
    .all<{ id: string }>();
  const summary: Record<JobTickResult, number> = { advanced: 0, done: 0, error: 0, failed: 0, skipped: 0 };
  for (const r of rows.results) summary[await runJobBatch(env, rt, r.id, now)]++;
  return summary;
}

// Jobs runner (CLAUDE.md §٥ «CPU»): الشغل التقيل بيتقسم دفعات صغيرة، والـ Cron بيكمل دفعة كل مرة.
// أثر الدفعة + تقدم الـ cursor بيتكتبوا في نفس الـ batch — الدفعة متتعملش مرتين لو التشغيلة اتقطعت.
import type { Env } from './env';
import type { JobRecord } from '../contracts/module';
import type { Runtime } from './registry';
import { TxImpl, isGuardViolation } from './tx';
import { ulid } from '../shared/ulid';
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

/** 'lost-lease' = الـ lease بتاع التشغيلة دي انتهى وworker تاني مسكه ← ولا نتيجة ولا أثر اتكتب (AUD-011b-B3f). */
export type JobTickResult = 'advanced' | 'done' | 'error' | 'failed' | 'skipped' | 'lost-lease';

/** SELECT الـ fence: الـ job لسه ماسكه نفس الـ token اللي التشغيلة دي خدته. */
const LEASE_HELD_SQL = 'SELECT 1 FROM jobs WHERE id = ?1 AND lease_token = ?2';

export async function runJobBatch(env: Env, rt: Runtime, jobId: string, now: Date = new Date()): Promise<JobTickResult> {
  const db = env.DB;
  const nowIso = now.toISOString();
  const lease = new Date(now.getTime() + JOB_LEASE_MS).toISOString();
  const token = ulid();
  const row = await db
    .prepare(
      `UPDATE jobs SET status = 'running', locked_until = ?2, lease_token = ?4, updated_at = ?3
       WHERE id = ?1 AND status IN ('queued', 'running') AND (locked_until IS NULL OR locked_until <= ?3)
       RETURNING id, type, payload_json, cursor, progress, attempts`,
    )
    .bind(jobId, lease, nowIso, token)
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
    // الـ fence: guard في أول الـ batch ← لو الـ lease اتاخد، أثر الدفعة وتقدم الـ cursor بيترفضوا مع بعض.
    tx.assert(LEASE_HELD_SQL, [row.id, token]);
    tx.addInfra(
      db
        .prepare(
          `UPDATE jobs SET cursor = ?2, status = ?3, progress = progress + ?4, attempts = 0, error = NULL,
             locked_until = NULL, lease_token = NULL, updated_at = ?5 WHERE id = ?1 AND lease_token = ?6`,
        )
        .bind(row.id, res.cursor, res.done ? 'done' : 'running', res.processed ?? 0, nowIso, token),
    );
    await tx.commitByRuntime();
    return res.done ? 'done' : 'advanced';
  } catch (e) {
    // worker أحدث مسك الـ lease (الـ guard رفض الـ batch أو الـ job نفسه فشل بعد انتهاء الـ lease) ← no-op.
    if (!(await leaseHeld(db, row.id, token))) return 'lost-lease';
    const attempts = row.attempts + 1;
    const final = attempts >= MAX_JOB_ATTEMPTS || !reg;
    const update = db
      .prepare(
        `UPDATE jobs SET attempts = ?2, error = ?3, status = ?4, locked_until = NULL, lease_token = NULL, updated_at = ?5
         WHERE id = ?1 AND lease_token = ?6`,
      )
      .bind(row.id, attempts, String((e as Error)?.message ?? e).slice(0, 2000), final ? 'failed' : 'running', nowIso, token);
    // نفس الـ fence على الفشل: الـ lease ضاع بين الفحص والكتابة ← ولا attempts ولا تنبيه.
    const fence = db
      .prepare(`INSERT INTO tx_guards (ok) SELECT NULL WHERE NOT EXISTS (${LEASE_HELD_SQL})`)
      .bind(row.id, token);
    try {
      if (!final) {
        await db.batch([fence, update]);
        return 'error';
      }
      await db.batch([
        fence,
        update,
        ...systemAlertStatements(db, {
          dedupeKey: `job_failed:${row.id}`,
          title: `Job فشل نهائي: ${row.type} (${row.id})`,
          actor: 'cron:jobs',
          now,
        }),
      ]);
      return 'failed';
    } catch (e2) {
      if (isGuardViolation(e2)) return 'lost-lease';
      throw e2;
    }
  }
}

async function leaseHeld(db: D1Database, id: string, token: string): Promise<boolean> {
  return (await db.prepare(LEASE_HELD_SQL).bind(id, token).first()) !== null;
}

export async function runJobs(env: Env, rt: Runtime, now: Date = new Date(), maxBatches = JOBS_PER_TICK) {
  const rows = await env.DB.prepare(
    `SELECT id FROM jobs WHERE status IN ('queued', 'running') AND (locked_until IS NULL OR locked_until <= ?1)
     ORDER BY created_at LIMIT ?2`,
  )
    .bind(now.toISOString(), maxBatches)
    .all<{ id: string }>();
  const summary: Record<JobTickResult, number> = { advanced: 0, done: 0, error: 0, failed: 0, skipped: 0, 'lost-lease': 0 };
  for (const r of rows.results) summary[await runJobBatch(env, rt, r.id, now)]++;
  return summary;
}

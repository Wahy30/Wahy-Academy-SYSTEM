// Jobs runner (CLAUDE.md §٥ «CPU»): الشغل التقيل بيتقسم دفعات صغيرة، والـ Cron بيكمل دفعة كل مرة.
// أثر الدفعة + تقدم الـ cursor بيتكتبوا في نفس الـ batch — الدفعة متتعملش مرتين لو التشغيلة اتقطعت.
import type { Env } from './env';
import type { HandlerTx, JobBatchResult, JobRecord } from '../contracts/module';
import type { Runtime } from './registry';
import { TxImpl } from './tx';
import { systemAlertStatements } from './alerts';
import { cairoToday } from '../shared/time';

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
  let job: JobRecord | undefined;
  let invalidPayload=false;

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const fence = "SELECT 1 FROM jobs WHERE id = ?1 AND locked_until = ?2 AND cursor IS ?3 AND progress = ?4 AND attempts = ?5 AND status = 'running'";
  const fenceArgs = [row.id, lease, row.cursor, row.progress, row.attempts];
  const ownsLease = async () => !!(await db.prepare(fence).bind(...fenceArgs).first());
  const newTx = () => new TxImpl({ db, module: reg?.module.def ?? { name: 'jobs', tables: [], emits: [] }, actor: `job:${row.type}`, now: () => now, runtimeCommitOnly: true });
  const commitProgress = async (tx: TxImpl, res: JobBatchResult): Promise<JobTickResult> => {
    tx.assert(fence, fenceArgs);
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
  };
  try {
    if (!reg) throw new Error(`unknown job type "${row.type}"`);
    let payload:unknown;
    try {payload=row.payload_json===null?null:JSON.parse(row.payload_json);}catch{invalidPayload=true;throw new Error('invalid job payload');}
    job={id:row.id,type:row.type,cursor:row.cursor,payload,progress:row.progress,attempts:row.attempts};
    const tx = newTx();
    const checkpoint = reg.fn.deliveryCheckpoint ? async (write: (tx: HandlerTx) => void) => {
      const durable = newTx(); durable.assert(fence, fenceArgs); write(durable); await durable.commitByRuntime();
    } : undefined;
    const res = await reg.fn(job, { env, tx, now, ...(checkpoint ? { checkpoint } : {}) });
    // P0 (5 ديسمبر 2026): job بيرجع نفس الـcursor بنفس عدد المعالجة = مش بيتقدم. قبل كده كان بيفضل
    // 'running' للأبد وياخد مكانه في أول الطابور كل تشغيلة، فباقي الـjobs مكانتش بتتقدم خالص.
    // دلوقتي الوقفة بتتحسب محاولة، فبعد MAX_JOB_ATTEMPTS الـjob بيفشل ويسيب الطابور يمشي.
    if (!res.done && res.cursor === row.cursor && (res.processed ?? 0) === 0) throw new Error(`job "${row.type}" made no progress at cursor ${row.cursor ?? 'null'}`);
    return await commitProgress(tx, res);
  } catch (e) {
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    if (!await ownsLease()) return 'skipped';
    // Retry only the first candidate in a fresh transaction after the failed batch.
    if (job && reg?.fn.isolate) {
      try {
        const item = await reg.fn.isolate(job, { env, now });
        if (!item) return await commitProgress(newTx(), {cursor: row.cursor, done: true});
        const single = newTx();
        try { return await commitProgress(single, await item.run(single)); } catch {
          const skipped = newTx();
          skipped.addInfra(...systemAlertStatements(db, {
            // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
            dedupeKey: `job_item_failed:${cairoToday(now)}:${item.cursor}`,
            title: 'تعذر توليد حصص اشتراك، راجع الاشتراك ' + item.cursor,
            actor: 'cron:jobs', now,
          }));
          return await commitProgress(skipped, {cursor: item.cursor, done: false, processed: 0});
        }
      } catch {
        if (!await ownsLease()) return 'skipped';
        // If recovery itself fails, keep the original retry policy.
      }
    }
    const attempts = row.attempts + 1;
    const final = attempts >= MAX_JOB_ATTEMPTS || !reg || invalidPayload;
    const update = db
      .prepare(`UPDATE jobs SET attempts = ?2, error = ?3, status = ?4, locked_until = NULL, updated_at = ?5 WHERE id = ?1`)
      // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
      .bind(row.id, attempts, invalidPayload?'invalid job payload':row.type==='imports.oldChatClassify'?'old chat classification failed':String((e as Error)?.message ?? e).slice(0, 2000), final ? 'failed' : 'running', nowIso);
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const failureTx = newTx();
    failureTx.assert(fence, fenceArgs);
    failureTx.addInfra(update);
    if (final) failureTx.addInfra(...systemAlertStatements(db, {
      dedupeKey: `job_failed:${row.id}`,
      title: `Job فشل نهائي: ${row.type} (${row.id})`,
      actor: 'cron:jobs', now,
    }));
    try { await failureTx.commitByRuntime(); } catch (failure) {
      if (!await ownsLease()) return 'skipped';
      throw failure;
    }
    return final ? 'failed' : 'error';
  }
}

// P0 (٥ ديسمبر ٢٠٢٦): لو الـ isolate مات وسط الشغل (CPU/زمن) الـ lease بيفضل ماسك والـ job بيفضل 'running'
// للأبد: كل تشغيلة بتاخده من أول الطابور ومبتخلصش. هنا الـ lease المنتهي بيتحسب محاولة فاشلة،
// وبعد MAX_JOB_ATTEMPTS الـ job بيفشل بتنبيه بدل ما يقفل الطابور.
export async function reapExpiredLeases(env: Env, now: Date = new Date()) {
  const nowIso = now.toISOString();
  const expired = await env.DB.prepare(
    `SELECT id, type, attempts FROM jobs WHERE status = 'running' AND locked_until IS NOT NULL AND locked_until <= ?1 LIMIT 20`,
  ).bind(nowIso).all<{ id: string; type: string; attempts: number }>();
  let failed = 0;
  for (const j of expired.results) {
    const attempts = j.attempts + 1, final = attempts >= MAX_JOB_ATTEMPTS;
    const stmts = [env.DB.prepare(
      `UPDATE jobs SET attempts = ?2, status = ?3, error = ?4, locked_until = NULL, updated_at = ?5 WHERE id = ?1 AND status = 'running' AND locked_until IS NOT NULL AND locked_until <= ?5`,
    ).bind(j.id, attempts, final ? 'failed' : 'running', 'job lease expired (timeout)', nowIso)];
    if (final) {
      stmts.push(...systemAlertStatements(env.DB, { dedupeKey: `job_failed:${j.id}`, title: `Job فشل نهائي (timeout): ${j.type} (${j.id})`, actor: 'cron:jobs', now }));
      failed++;
    }
    await env.DB.batch(stmts);
  }
  return { expired: expired.results.length, failed };
}

export async function runJobs(env: Env, rt: Runtime, now: Date = new Date(), maxBatches = JOBS_PER_TICK) {
  await reapExpiredLeases(env, now);
  const rows = await env.DB.prepare(
    `SELECT id FROM jobs WHERE status IN ('queued', 'running') AND (locked_until IS NULL OR locked_until <= ?1)
     ORDER BY created_at LIMIT ?2`,
  )
    .bind(now.toISOString(), maxBatches)
    .all<{ id: string }>();
  const summary: Record<JobTickResult, number> = { advanced: 0, done: 0, error: 0, failed: 0, skipped: 0 };
  // H-03: one job's unexpected infrastructure failure (outside its own retry path) must not stop the rest of the tick.
  // The lease it holds expires and the reaper applies the normal attempt policy on a later tick.
  for (const r of rows.results) {
    let result: JobTickResult;
    try { result = await runJobBatch(env, rt, r.id, now); } catch (e) { console.error('job tick failed', r.id, (e as Error)?.message ?? e); result = 'error'; }
    summary[result]++;
  }
  return summary;
}

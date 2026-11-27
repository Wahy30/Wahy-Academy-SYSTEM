// Outbox dispatcher (CLAUDE.md §٤ «نمط Outbox»).
// - بعد الرد (ctx.waitUntil) أو من الـ Cron كل ٥ دقايق.
// - lease على الحدث عشان تشغيلتين ميمسكوش نفس الحدث في نفس الوقت.
// - كل handler: الأثر + سطر event_handlers_done في نفس الـ batch ← لو اتنفذ قبل كده يتخطى، ولو اتسابق اتنين الـ UNIQUE بيرفض التاني كله.
// - فشل ← attempts+1 و status=failed؛ الـ Cron يعيده لحد ٥ مرات؛ بعدها failed نهائي + مهمة تنبيه.
import type { Env } from './env';
import { MAX_EVENT_ATTEMPTS, type EventEnvelope, type EventName } from '../contracts/events';
import type { Ulid } from '../contracts/types';
import type { Runtime } from './registry';
import { TxImpl } from './tx';
import { systemAlertStatements } from './alerts';

/** مدة الـ lease. أطول من أي تشغيل handler طبيعي، وأقصر من فترة الـ Cron. */
export const EVENT_LEASE_MS = 2 * 60 * 1000;
/** أقصى عدد أحداث في تشغيلة Cron واحدة (حد الـ CPU). */
export const OUTBOX_BATCH_LIMIT = 50;
/** الأحداث اللي handlers بتطلعها بتتشغل فورًا لحد العمق ده؛ الباقي للـ Cron. */
const MAX_CHAIN_DEPTH = 3;

interface EventRow {
  id: string;
  name: string;
  payload_json: string;
  emitted_by: string;
  at: string;
  status: string;
  attempts: number;
}

export type DispatchResult = 'done' | 'retry' | 'failed' | 'skipped';

function isUniqueViolation(e: unknown): boolean {
  return /UNIQUE constraint failed: event_handlers_done/i.test(String((e as Error)?.message ?? e));
}

export async function dispatchEvent(env: Env, rt: Runtime, eventId: Ulid, now: Date = new Date(), depth = 0): Promise<DispatchResult> {
  const db = env.DB;
  const nowIso = now.toISOString();
  const lease = new Date(now.getTime() + EVENT_LEASE_MS).toISOString();

  const ev = await db
    .prepare(
      `UPDATE events SET locked_until = ?2, updated_at = ?3
       WHERE id = ?1 AND status IN ('pending', 'failed') AND attempts < ?4
         AND (locked_until IS NULL OR locked_until <= ?3)
       RETURNING id, name, payload_json, emitted_by, at, status, attempts`,
    )
    .bind(eventId, lease, nowIso, MAX_EVENT_ATTEMPTS)
    .first<EventRow>();
  if (!ev) return 'skipped';

  const bindings = rt.handlersByEvent.get(ev.name as EventName) ?? [];
  const doneRows = await db.prepare('SELECT handler FROM event_handlers_done WHERE event_id = ?1').bind(ev.id).all<{ handler: string }>();
  const done = new Set(doneRows.results.map((r) => r.handler));

  const errors: string[] = [];
  const chained: Ulid[] = [];
  let envelope: EventEnvelope | undefined;
  // decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
  try {
    envelope = { id: ev.id, name: ev.name as EventName, payload: JSON.parse(ev.payload_json), emittedBy: ev.emitted_by, at: ev.at, attempts: ev.attempts };
  } catch {
    errors.push('invalid event payload JSON');
  }
  for (const b of bindings) {
    if (!envelope || done.has(b.key)) continue;
    const tx = new TxImpl({ db, module: b.module.def, actor: `handler:${b.key}`, now: () => now, runtimeCommitOnly: true });
    try {
      await b.fn(envelope, { env, tx, now });
      tx.addInfra(
        db.prepare('INSERT INTO event_handlers_done (event_id, handler, at) VALUES (?1, ?2, ?3)').bind(ev.id, b.key, nowIso),
      );
      const { eventIds } = await tx.commitByRuntime();
      chained.push(...eventIds);
    } catch (e) {
      if (isUniqueViolation(e)) continue; // تشغيلة تانية نفذته — الأثر اتكتب مرة واحدة بس
      errors.push(`${b.key}: ${String((e as Error)?.message ?? e).slice(0, 500)}`);
    }
  }

  if (errors.length === 0) {
    await db
      .prepare(`UPDATE events SET status = 'done', locked_until = NULL, last_error = NULL, updated_at = ?2 WHERE id = ?1`)
      .bind(ev.id, nowIso)
      .run();
    if (depth < MAX_CHAIN_DEPTH) for (const id of chained) await dispatchEvent(env, rt, id, now, depth + 1);
    return 'done';
  }

  const attempts = ev.attempts + 1;
  const lastError = errors.join(' | ').slice(0, 2000);
  const update = db
    .prepare(`UPDATE events SET status = 'failed', attempts = ?2, last_error = ?3, locked_until = NULL, updated_at = ?4 WHERE id = ?1`)
    .bind(ev.id, attempts, lastError, nowIso);
  if (attempts >= MAX_EVENT_ATTEMPTS) {
    await db.batch([
      update,
      ...systemAlertStatements(db, {
        dedupeKey: `event_failed:${ev.id}`,
        title: `حدث فشل نهائي بعد ${attempts} محاولات: ${ev.name} (${ev.id})`,
        actor: 'cron:outbox',
        now,
      }),
    ]);
    return 'failed';
  }
  await update.run();
  return 'retry';
}

/** الـ Cron: يلم أي حدث pending أو failed (أقل من ٥ محاولات) ويعيد تشغيله. */
export async function runOutbox(env: Env, rt: Runtime, now: Date = new Date(), limit = OUTBOX_BATCH_LIMIT) {
  const rows = await env.DB.prepare(
    `SELECT id FROM events
     WHERE status IN ('pending', 'failed') AND attempts < ?1 AND (locked_until IS NULL OR locked_until <= ?2)
     ORDER BY at LIMIT ?3`,
  )
    .bind(MAX_EVENT_ATTEMPTS, now.toISOString(), limit)
    .all<{ id: string }>();
  const summary: Record<DispatchResult, number> = { done: 0, retry: 0, failed: 0, skipped: 0 };
  for (const r of rows.results) summary[await dispatchEvent(env, rt, r.id, now)]++;
  return summary;
}

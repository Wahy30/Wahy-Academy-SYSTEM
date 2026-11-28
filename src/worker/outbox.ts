// Outbox dispatcher (CLAUDE.md §٤ «نمط Outbox»).
// - بعد الرد (ctx.waitUntil) أو من الـ Cron كل ٥ دقايق.
// - lease على الحدث عشان تشغيلتين ميمسكوش نفس الحدث في نفس الوقت.
// - كل handler: الأثر + سطر event_handlers_done في نفس الـ batch ← لو اتنفذ قبل كده يتخطى، ولو اتسابق اتنين الـ UNIQUE بيرفض التاني كله.
// - فشل ← attempts+1 و status=failed؛ الـ Cron يعيده لما يحين موعد المحاولة؛ بعد ٥ محاولات تنبيه مجمع.
import type { Env } from './env';
import { MAX_EVENT_ATTEMPTS, type EventEnvelope, type EventName } from '../contracts/events';
import type { Ulid } from '../contracts/types';
import type { Runtime } from './registry';
import { TxImpl } from './tx';
import { deadEventAlertStatements } from './dead-event-alerts';
import { cairoToday } from '../shared/time';
import { ApiError } from '../contracts/api';

/** مدة الـ lease. أطول من أي تشغيل handler طبيعي، وأقصر من فترة الـ Cron. */
export const EVENT_LEASE_MS = 2 * 60 * 1000;
/** أقصى عدد أحداث في تشغيلة Cron واحدة (حد الـ CPU). */
export const OUTBOX_BATCH_LIMIT = 50;
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const OUTBOX_RETRY_BASE_MS = 5 * 60_000;
export const OUTBOX_RETRY_MAX_MS = 60 * 60_000;
export const retryDelayMs = (attempts: number) => Math.min(OUTBOX_RETRY_MAX_MS, OUTBOX_RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1));
type FailureKind = 'invalid_payload' | 'handler_failure';
export const outboxAlertKey = (kind: FailureKind, now: Date) => `event_failed:${kind}:${cairoToday(now)}`;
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

export async function dispatchEvent(env: Env, rt: Runtime, eventId: Ulid, now: Date = new Date(), depth = 0, budget?: { remaining: number }): Promise<DispatchResult> {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if (budget && budget.remaining-- <= 0) return 'skipped';
  const db = env.DB;
  const nowIso = now.toISOString();
  const lease = new Date(now.getTime() + EVENT_LEASE_MS).toISOString();

  const ev = await db
    .prepare(
      `UPDATE events SET locked_until = ?2, updated_at = ?3
       WHERE id = ?1 AND status IN ('pending', 'failed') AND attempts < ?4
         AND (locked_until IS NULL OR locked_until <= ?3) AND (next_attempt_at IS NULL OR next_attempt_at <= ?3)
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
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const result = await db.prepare(`UPDATE events SET status = 'done', locked_until = NULL, last_error = NULL, next_attempt_at = NULL, failure_kind = NULL, updated_at = ?2 WHERE id = ?1 AND locked_until = ?3`).bind(ev.id, nowIso, lease).run();
    if (result.meta.changes !== 1) return 'skipped';
    if (depth < MAX_CHAIN_DEPTH) for (const id of chained) { if (budget && budget.remaining <= 0) break; await dispatchEvent(env, rt, id, now, depth + 1, budget); }
    return 'done';
  }

  const attempts = ev.attempts + 1;
  const lastError = errors.join(' | ').slice(0, 2000);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const final = attempts >= MAX_EVENT_ATTEMPTS, kind: FailureKind = envelope ? 'handler_failure' : 'invalid_payload';
  const next = final ? null : new Date(now.getTime() + retryDelayMs(attempts)).toISOString();
  const update = db.prepare(`UPDATE events SET status = 'failed', attempts = ?2, last_error = ?3, locked_until = NULL, updated_at = ?4, next_attempt_at = ?5, failure_kind = ?6 WHERE id = ?1 AND locked_until = ?7`).bind(ev.id, attempts, lastError, nowIso, next, kind, lease);
  if (final) {
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const tx = new TxImpl({ db, module: { name: 'outbox', tables: [], emits: [] }, actor: 'cron:outbox', now: () => now });
    tx.assert('SELECT 1 FROM events WHERE id = ?1 AND locked_until = ?2', [ev.id, lease]);
    tx.addInfra(update, ...deadEventAlertStatements(db, {
      dedupeKey: outboxAlertKey(kind, now),
      title: kind === 'invalid_payload' ? 'أحداث فشلت نهائيًا: بيانات حدث غير صالحة' : 'أحداث فشلت نهائيًا: خطأ في المعالجة',
      actor: 'cron:outbox', now, eventId: ev.id,
    }));
    try { await tx.commit(); } catch (e) { if (e instanceof ApiError && e.code === 'conflict') return 'skipped'; throw e; }
    return 'failed';
  }
  return (await update.run()).meta.changes === 1 ? 'retry' : 'skipped';
}

/** الـ Cron: يلم أي حدث pending أو failed (أقل من ٥ محاولات) ويعيد تشغيله. */
export async function runOutbox(env: Env, rt: Runtime, now: Date = new Date(), limit = OUTBOX_BATCH_LIMIT) {
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('outbox limit must be a positive safe integer');
  const budget = { remaining: Math.min(limit, OUTBOX_BATCH_LIMIT) };
  const rows = await env.DB.prepare(
    `SELECT id FROM events
     WHERE status IN ('pending', 'failed') AND attempts < ?1 AND (locked_until IS NULL OR locked_until <= ?2) AND (next_attempt_at IS NULL OR next_attempt_at <= ?2)
     ORDER BY at, id LIMIT ?3`,
  )
    .bind(MAX_EVENT_ATTEMPTS, now.toISOString(), budget.remaining)
    .all<{ id: string }>();
  const summary: Record<DispatchResult, number> = { done: 0, retry: 0, failed: 0, skipped: 0 };
  for (const r of rows.results) { if (budget.remaining <= 0) break; summary[await dispatchEvent(env, rt, r.id, now, 0, budget)]++; }
  return summary;
}

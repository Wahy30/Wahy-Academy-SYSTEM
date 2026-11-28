// منطق وحدة core — الكاتب الوحيد لجداولها.
import type { Tx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { readCronHealth } from './health-queries';
import { CRON_STALE_AFTER_MS } from '../../worker/cron-health-policy';
export { readCronHealth } from './health-queries';
import { systemAlertStatements } from '../../worker/alerts';
import { cairoToday } from '../../shared/time';
import type { ActorRef } from '../../contracts/types';

export const HEALTH_KEY = 'system.last_health_check';

/**
 * بيكتب لحظة الفحص في settings (مع audit) ويقراها تاني.
 * ملحوظة: قيمة `before` بتتقرا برّا الـ batch (D1 مفيهاش transactions تفاعلية). هنا مفيش مشكلة (مفتاح فحص بس).
 * القاعدة للوحدات: أي UPDATE بيعتمد على قيمة اتقرت قبله يحط `WHERE updated_at = ?` في الـ UPDATE نفسه،
 * ولو `changes = 0` يرجع `conflict`.
 */
export async function recordHealthCheck(db: D1Database, tx: Tx, now: Date) {
  const at = now.toISOString();
  const before = await db.prepare('SELECT value_json FROM settings WHERE key = ?1').bind(HEALTH_KEY).first<{ value_json: string }>();
  tx.run(
    `INSERT INTO settings (id, key, value_json, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?4)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    [ulid(), HEALTH_KEY, JSON.stringify({ at }), at, tx.actor],
    { entity: 'settings', entityId: HEALTH_KEY, action: 'update', before: before ? JSON.parse(before.value_json) : null, after: { at } },
  );
  await tx.commit();
  const row = await db.prepare('SELECT updated_at FROM settings WHERE key = ?1').bind(HEALTH_KEY).first<{ updated_at: string }>();
  return { wrote: at, read: row?.updated_at ?? null };
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// The two-hour threshold is for the five-minute schedule only; daily is normally 24 hours apart.
// The authenticated POST health check can detect a stopped scheduler; absent/unknown history is not a known stale success.
export async function checkCronHealth(db: D1Database, now: Date, actor: ActorRef) {
  const health = await readCronHealth(db, now), last = health.every5m.last_success_at;
  if (last && now.getTime() - Date.parse(last) > CRON_STALE_AFTER_MS.every5m) {
    await db.batch(systemAlertStatements(db, {dedupeKey: `cron_stale:every5m:${cairoToday(now)}`, title: 'آخر تشغيل ناجح للـ Cron (كل ٥ دقايق) من أكتر من ساعتين', actor, now}));
  }
  return health;
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Use registered names only (raw unknown types may contain text); no payload, cursor or error is read.
// Missing history or registry is unknown, not zero; an observed type with no failures is a known zero.
export async function readFailedJobCounts(db: D1Database, names: readonly string[] | undefined) {
  if (!names) return {failed_jobs_by_name: null, unregistered_failed_job_count: null};
  const rows = (await db.prepare("SELECT type, SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed_count FROM jobs WHERE deleted_at IS NULL GROUP BY type").all<{type:string;failed_count:number}>()).results;
  const counts = new Map(rows.map(r => [r.type, r.failed_count]));
  const known = new Set(names);
  return {failed_jobs_by_name: Object.fromEntries(names.map(name => [name, counts.get(name) ?? null])), unregistered_failed_job_count: rows.reduce((n,r) => n + (known.has(r.type) ? 0 : r.failed_count), 0)};
}

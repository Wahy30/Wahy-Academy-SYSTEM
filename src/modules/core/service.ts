// منطق وحدة core — الكاتب الوحيد لجداولها.
import type { Tx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { cronHeartbeatKey } from '../../worker/cron';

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
export async function readCronHealth(db: D1Database, now: Date) {
  const rows = (await db.prepare('SELECT key, value_json FROM settings WHERE key IN (?1, ?2) AND deleted_at IS NULL').bind(cronHeartbeatKey('every5m'), cronHeartbeatKey('daily')).all<{key:string;value_json:string}>()).results;
  function read(name: 'every5m' | 'daily') {
    const row = rows.find(r => r.key === cronHeartbeatKey(name));
    const empty = {at: null, age_seconds: null, failed_hooks: [] as string[], outbox_failed: null, outbox_alert_failed: null};
    if (!row) return empty;
    try {
      const v = JSON.parse(row.value_json), time = typeof v?.at === 'string' ? Date.parse(v.at) : NaN;
      if (!Number.isFinite(time)) return empty;
      const failed = name === 'daily' ? v.result?.failed : v.result?.hooks?.failed;
      return {at: v.at as string, age_seconds: Math.max(0, Math.floor((now.getTime() - time) / 1000)), failed_hooks: Array.isArray(failed) ? failed.filter((x:unknown): x is string => typeof x === 'string') : [], outbox_failed: typeof v.result?.outbox_failed === 'boolean' ? v.result.outbox_failed as boolean : null, outbox_alert_failed: typeof v.result?.outbox_alert_failed === 'boolean' ? v.result.outbox_alert_failed as boolean : null};
    } catch { return empty; }
  }
  return {every5m: read('every5m'), daily: read('daily')};
}

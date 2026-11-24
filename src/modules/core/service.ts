// منطق وحدة core — الكاتب الوحيد لجداولها.
import type { Tx } from '../../contracts/module';
import { ulid } from '../../shared/ulid';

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

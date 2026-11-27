// منطق وحدة core — الكاتب الوحيد لجداولها.
export const HEALTH_KEY = 'system.last_health_check';

// decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
export async function readHealthCheck(db: D1Database) {
  const row = await db.prepare('SELECT 1 AS ok').first<{ ok: number }>();
  return { read: row?.ok === 1 };
}

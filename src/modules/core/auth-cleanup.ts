// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك
// Phase 1 B2 (TASKS.md مهمة ٢): retention for old login_attempts and user_sessions rows.
// Bounded (one page per table per tick), idempotent (the eligibility condition is repeated in the DELETE,
// so a row touched after the SELECT stays), audited (one audit row per page with the deleted ids).
import type { HandlerCtx, PeriodicHook } from '../../contracts/module';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Retention periods are proposals, not owner-approved. */
export const AUTH_RETENTION = {
  /** A session row is kept this long after it expired or was revoked. */
  sessionDays: 30,
  /** A rate-limit row is kept this long after its last failure, and only once it is not locked. */
  loginAttemptDays: 7,
  /** Rows per table per 5-minute tick. */
  pageSize: 100,
} as const;

interface Purge { table: 'user_sessions' | 'login_attempts'; eligible: string; order: string; days: number }
const PURGES: readonly Purge[] = [
  // expires_at is indexed (idx_user_sessions_expires); revoked rows also carry deleted_at.
  { table: 'user_sessions', eligible: '(expires_at < ?1 OR (deleted_at IS NOT NULL AND deleted_at < ?1))', order: 'expires_at, id', days: AUTH_RETENTION.sessionDays },
  { table: 'login_attempts', eligible: '(updated_at < ?1 AND (locked_until IS NULL OR locked_until < ?2))', order: 'updated_at, id', days: AUTH_RETENTION.loginAttemptDays },
];

async function purge({ env, tx, now }: HandlerCtx, p: Purge) {
  const cutoff = new Date(now.getTime() - p.days * DAY_MS).toISOString(), at = now.toISOString();
  const { results } = await env.DB.prepare(`SELECT id FROM ${p.table} WHERE ${p.eligible} ORDER BY ${p.order} LIMIT ?3`)
    .bind(cutoff, at, AUTH_RETENTION.pageSize).all<{ id: string }>();
  if (!results.length) return;
  const ids = results.map((r) => r.id);
  tx.run(`DELETE FROM ${p.table} WHERE ${p.eligible} AND id IN (SELECT value FROM json_each(?3))`, [cutoff, at, JSON.stringify(ids)], {
    entity: p.table, entityId: ids[0]!, action: 'retention_purge', after: { row_ids: ids, cutoff, retention_days: p.days },
  });
}

export const authRetentionCleanup: PeriodicHook = async (ctx) => {
  for (const p of PURGES) await purge(ctx, p);
};

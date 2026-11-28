// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// اقتراح من المهندس وشات جي بي تي، غير مؤكد من المالك
// Phase 1 B2 (TASKS.md مهمة ٢): retention for old login_attempts and user_sessions rows.
// Bounded daily pages, atomic eligibility recheck and counts-only audit receipts.
import type { HandlerCtx, DailyHook } from '../../contracts/module';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Retention periods are proposals, not owner-approved. */
export const AUTH_RETENTION = {
  /** A session row is kept this long after it expired or was revoked. */
  sessionDays: 30,
  /** A rate-limit row is kept this long after its last failure, and only once it is not locked. */
  loginAttemptDays: 7,
  /** Rows per table per daily tick; at most 100 across both tables. */
  pageSize: 50,
} as const;

interface Purge { table: 'user_sessions' | 'login_attempts'; eligible: string; order: string; days: number }
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const canonical = (column: string) => `strftime('%Y-%m-%dT%H:%M:%fZ',${column})=${column}`;
const PURGES: readonly Purge[] = [
  // Revocation is independently sufficient, but recent revocations/updates and malformed dates are retained.
  { table: 'user_sessions', eligible: `((expires_at < ?1 OR deleted_at < ?1) AND ${canonical('expires_at')} AND (deleted_at IS NULL OR (deleted_at < ?1 AND ${canonical('deleted_at')})) AND updated_at < ?1 AND ${canonical('updated_at')})`, order: 'expires_at, id', days: AUTH_RETENTION.sessionDays },
  { table: 'login_attempts', eligible: `(updated_at < ?1 AND ${canonical('updated_at')} AND first_fail_at < ?1 AND ${canonical('first_fail_at')} AND (locked_until IS NULL OR (locked_until <= ?2 AND ${canonical('locked_until')})))`, order: 'updated_at, id', days: AUTH_RETENTION.loginAttemptDays },
];
// A nonempty run leaves at least one receipt keyed by the scheduled instant, not by an affected row ID.
const RECEIPT = "SELECT 1 FROM audit_log WHERE entity IN ('user_sessions','login_attempts') AND entity_id=?1 AND action='retention_purge'";

async function purge({ env, tx, now }: HandlerCtx, p: Purge) {
  const cutoff = new Date(now.getTime() - p.days * DAY_MS).toISOString(), at = now.toISOString();
  const { results } = await env.DB.prepare(`SELECT id FROM ${p.table} WHERE ${p.eligible} ORDER BY ${p.order} LIMIT ?3`)
    .bind(cutoff, at, AUTH_RETENTION.pageSize).all<{ id: string }>();
  if (!results.length) return;
  const ids = results.map((r) => r.id);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Exact count at commit or roll back both tables. Never audit candidate IDs.
  const predicate = `${p.eligible} AND id IN (SELECT value FROM json_each(?3))`, params = [cutoff, at, JSON.stringify(ids)];
  tx.assert(`SELECT 1 WHERE (SELECT COUNT(*) FROM ${p.table} WHERE ${predicate})=?4`, [...params, ids.length]);
  tx.run(`DELETE FROM ${p.table} WHERE ${predicate}`, params, {
    entity: p.table, entityId: at, action: 'retention_purge', after: { count: ids.length, cutoff },
  });
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const authRetentionCleanup: DailyHook = async (ctx) => {
  // TODO(owner): approve retention days before production.
  if (ctx.env.APP_ENV !== 'local' && ctx.env.APP_ENV !== 'staging') return;
  const at = ctx.now.toISOString();
  if (await ctx.env.DB.prepare(RECEIPT).bind(at).first()) return;
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS ('+RECEIPT+')', [at]);
  for (const p of PURGES) await purge(ctx, p);
};

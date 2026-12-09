// Task 7b — pause lifecycle.
// Extracted from service.ts without changing behavior, transaction guards or Cron scheduling.
import type { HandlerTx } from '../../contracts/module';
import { cairoToday } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import { CANONICAL_FAMILY_SQL } from '../families/queries';
import { pauseHoldCandidates, type SubscriptionRow } from './queries';
import { cancelConflicts, dropFutureLessons } from './lesson-ops';
import { assertPauseSnapshot, endPauseHold, pauseDates, pausePolicy } from './pause-policy';

/** الرجوع التلقائي من الإيقاف المؤقت يوم الرجوع (بتوقيت القاهرة) — صفحة محدودة، والـ job بيولّد الحصص بعدها. */
export async function autoResume(db: D1Database, tx: HandlerTx, today: string, now: Date, limit = 100) {
  const { results } = await db.prepare(`SELECT s.* FROM subscriptions s JOIN families f ON f.id = s.family_id
    WHERE s.status = 'paused' AND s.deleted_at IS NULL AND s.pause_id IS NOT NULL AND s.pause_released_on IS NULL
      AND s.pause_return_date <= ?1 AND s.pause_hold_until > ?1 AND s.pause_return_date < s.pause_hold_until
      AND f.merged_into_id IS NULL AND f.deleted_at IS NULL AND f.anonymized_at IS NULL ORDER BY s.id LIMIT ?2`)
    .bind(today, limit).all<SubscriptionRow>();
  const at = now.toISOString();
  for (const r of results) {
    tx.expect('subscriptions', r.id, r.updated_at);
    assertPauseSnapshot(tx, r);
    tx.assert(`${CANONICAL_FAMILY_SQL} AND anonymized_at IS NULL`, [r.family_id], 'family_changed');
    tx.run(`UPDATE subscriptions SET status = 'active', paused_at = NULL, pause_return_date = NULL, pause_id = NULL, pause_hold_until = NULL,
      pause_warning_on = NULL, pause_warned_at = NULL, pause_released_on = NULL, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3 AND status = 'paused'`, [r.id, at, r.updated_at], {
      entity: 'subscriptions', entityId: r.id, action: 'resume', before: { status: 'paused', pause_return_date: r.pause_return_date }, after: { status: 'active', auto: true },
    });
    endPauseHold(tx, r);
    tx.emit('subscription.resumed', { subscriptionId: r.id, familyId: r.family_id });
  }
  return results.length;
}

/** Task 7b: bounded, idempotent hold transitions, executed by the existing Cron runtime. */
export async function processPauseHolds(db: D1Database, tx: HandlerTx, now: Date, limit = 10) {
  const today = cairoToday(now), at = now.toISOString();
  const rows = await pauseHoldCandidates(db, today, limit);
  const legacyPolicy = rows.some((r) => !r.pause_id) ? await pausePolicy(db) : null;
  for (const s of rows) {
    const legacy = !s.pause_id;
    const pauseId = s.pause_id ?? ulid();
    const dates = legacy ? pauseDates(new Date(s.paused_at ?? s.updated_at), legacyPolicy!) : { holdUntil: s.pause_hold_until!, warningOn: s.pause_warning_on! };
    const release = today >= dates.holdUntil;
    const dueForAuto = s.pause_return_date !== null && s.pause_return_date <= today && s.pause_return_date < dates.holdUntil;
    const warn = !release && !dueForAuto && !s.pause_warned_at && dates.warningOn <= today;
    if (!legacy && !release && !warn) continue;
    tx.expect('subscriptions', s.id, s.updated_at);
    assertPauseSnapshot(tx, s);
    tx.assert(`${CANONICAL_FAMILY_SQL} AND anonymized_at IS NULL`, [s.family_id], 'family_changed');
    tx.run(`UPDATE subscriptions SET pause_id = ?4, pause_hold_until = ?5, pause_warning_on = ?6, pause_warned_at = ?7,
      pause_released_on = ?8, updated_at = ?2 WHERE id = ?1 AND updated_at = ?3 AND status = 'paused' AND pause_released_on IS NULL`,
      [s.id, at, s.updated_at, pauseId, dates.holdUntil, dates.warningOn, warn ? at : s.pause_warned_at, release ? dates.holdUntil : null],
      { entity: 'subscriptions', entityId: s.id, action: release ? 'pause_release' : warn ? 'pause_warning' : 'pause_policy_initialize',
        after: { pause_id: pauseId, pause_hold_until: dates.holdUntil, pause_warning_on: dates.warningOn, pause_released_on: release ? dates.holdUntil : null } });
    if (release || (legacy && s.pause_return_date !== null && s.pause_return_date >= dates.holdUntil)) {
      dropFutureLessons(tx, s.id, now, 'pause_hold_released');
      await cancelConflicts(db, tx, s, now, !release);
    }
    if (release || warn) tx.emit('subscription.pauseHold', { subscriptionId: s.id, familyId: s.family_id, pauseId, phase: release ? 'ended' : 'warning' });
  }
  return rows.length;
}

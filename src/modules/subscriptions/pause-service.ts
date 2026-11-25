// Task 7b — pause lifecycle and shared subscription cleanup helpers.
// Extracted from service.ts without changing behavior, transaction guards or Cron scheduling.
import type { HandlerTx } from '../../contracts/module';
import { CAIRO_TZ, localDate } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import { CANONICAL_FAMILY_SQL } from '../families/queries';
import { openConflictsOf, OPEN_CONFLICTS_SNAPSHOT_SQL, pauseHoldCandidates, type SubscriptionRow } from './queries';
import { assertPauseSnapshot, endPauseHold, pauseDates, pausePolicy } from './pause-policy';

/** الحصص المجدولة الجاية بتتشال (بعلامة) — الإيقاف، والإيقاف المؤقت، والتغيير. `generatedOnly`: المتأجلة (حصص محددة) بتفضل. */
export function dropFutureLessons(tx: HandlerTx, subId: string, now: Date, reason: string, opts: { generatedOnly?: boolean; beforeIso?: string } = {}) {
  const at = now.toISOString();
  const extra = opts.generatedOnly ? 'AND schedule_id IS NOT NULL' : opts.beforeIso ? 'AND (schedule_id IS NOT NULL OR starts_at < ?3)' : '';
  tx.run(
    `UPDATE lessons SET deleted_at = ?2, updated_at = ?2 WHERE subscription_id = ?1 AND status = 'scheduled' AND deleted_at IS NULL AND starts_at > ?2 ${extra}`,
    opts.beforeIso && !opts.generatedOnly ? [subId, at, opts.beforeIso] : [subId, at],
    { entity: 'lessons', entityId: subId, action: 'drop_future', after: { subscription_id: subId, reason } },
  );
}

/**
 * التضاربات المفتوحة بقت مالهاش لازمة (الاشتراك وقف أو اتغير ← كلها؛ إيقاف مؤقت ← الجاية بس) ← cancelled + حدث لكل واحد
 * (tasks بتقفل مهمته). لقطة الـ ids جوه نفس الـ batch: تضارب اتسجل في نفس اللحظة ← الطلب بيتعاد.
 */
export async function cancelConflicts(db: D1Database, tx: HandlerTx, sub: SubscriptionRow, now: Date, futureOnly: boolean) {
  const open = await openConflictsOf(db, sub.id);
  tx.assert(OPEN_CONFLICTS_SNAPSHOT_SQL, [sub.id, open.map((c) => c.id).join(',')]);
  const at = now.toISOString();
  const targets = futureOnly ? open.filter((c) => c.starts_at > at) : open;
  if (!targets.length) return;
  tx.run(
    `UPDATE lesson_conflicts SET status = 'cancelled', resolution_key = 'subscription_closed', resolved_at = ?2, updated_at = ?2
     WHERE status = 'open' AND id IN (SELECT value FROM json_each(?1))`,
    [JSON.stringify(targets.map((c) => c.id)), at],
    { entity: 'lesson_conflicts', entityId: sub.id, action: 'cancel', after: { subscription_id: sub.id, conflicts: targets.length } },
  );
  for (const c of targets) {
    tx.emit('lesson.generationConflict', { conflictId: c.id, subscriptionId: sub.id, familyId: sub.family_id, teacherId: c.teacher_id, status: 'cancelled', openedAt: c.opened_at });
  }
}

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
    tx.assert(`${CANONICAL_FAMILY_SQL} AND anonymized_at IS NULL`, [r.family_id]);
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
  const today = localDate(now, CAIRO_TZ), at = now.toISOString();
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
    tx.assert(`${CANONICAL_FAMILY_SQL} AND anonymized_at IS NULL`, [s.family_id]);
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

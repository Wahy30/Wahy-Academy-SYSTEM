// Task 7b — tasks is the sole writer of contact reminders; old events cannot reopen them.
import type { EventHandler, PeriodicHook } from '../../contracts/module';
import { CAIRO_TZ, cairoToday, zonedToUtc } from '../../shared/time';
import { canonicalFamilyId, CANONICAL_FAMILY_SQL, getFamily } from '../families/queries';
import { getSubscription, PAUSE_WARNING_PENDING_SQL, releasedPausesNeedingReview } from '../subscriptions/queries';
import { cancelOpenTasks, createTask } from './service';
import { assertPauseSnapshot } from '../subscriptions/pause-policy';

export const pauseHoldTaskKey = (pauseId: string) => `pause_hold_warning:${pauseId}`;
export const onPauseHold: EventHandler<'subscription.pauseHold'> = async (event, { env, tx, now }) => {
  const p = event.payload, key = pauseHoldTaskKey(p.pauseId);
  if (p.phase === 'ended') return await cancelOpenTasks(env.DB, tx, [key], 'pause_hold_ended', now);
  const db = env.DB, today = cairoToday(now), s = await getSubscription(db, p.subscriptionId);
  if (!s?.pause_warning_on || !(await db.prepare(PAUSE_WARNING_PENDING_SQL).bind(s.id, p.pauseId, today).first())) return;
  const final = await canonicalFamilyId(db, s.family_id);
  const f = await getFamily(db, final);
  if (!f) {
    if (await canonicalFamilyId(db, final) !== final) throw new Error('family merged concurrently; retry');
    return;
  }
  if (f.anonymized_at || f.contact_opt_out) return;
  tx.assert(PAUSE_WARNING_PENDING_SQL, [s.id, p.pauseId, today]);
  // Assert even if createTask returns false: a concurrent merge must retry against its new canonical family.
  tx.assert(CANONICAL_FAMILY_SQL, [final]);
  await createTask(db, tx, { scope: 'family', familyId: final, subscriptionId: s.id, typeKey: 'pause_hold_warning',
    dueAt: zonedToUtc(s.pause_warning_on, '00:00', CAIRO_TZ).toISOString(), assigneeId: f.assignee_id, dedupeKey: key, contact: true }, now);
};

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// TASKS.md:144-145 — released holds require a new booking check, not automatic reactivation.
export const releasedPauseReview: PeriodicHook = async ({ env, tx, now }) => {
  for (const s of await releasedPausesNeedingReview(env.DB, cairoToday(now))) {
    assertPauseSnapshot(tx, s);
    await createTask(env.DB, tx, {scope: 'system', familyId: s.family_id, subscriptionId: s.id, typeKey: 'system_alert', suffix: 'موعد الرجوع عدى والحجز اتحرر، راجع الاشتراك', dueAt: now.toISOString(), assigneeId: null, dedupeKey: 'pause_return_review:' + s.pause_id}, now);
  }
};

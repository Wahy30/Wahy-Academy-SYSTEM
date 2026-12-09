// Shared lesson cleanup operations within the subscriptions module.
import type { HandlerTx } from '../../contracts/module';
import { openConflictsOf, OPEN_CONFLICTS_SNAPSHOT_SQL, type SubscriptionRow } from './queries';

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
  tx.assert(OPEN_CONFLICTS_SNAPSHOT_SQL, [sub.id, open.map((c) => c.id).join(',')], 'subscription_changed');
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

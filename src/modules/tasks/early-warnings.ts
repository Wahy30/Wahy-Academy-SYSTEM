// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import type { EventHandler, HandlerCtx } from '../../contracts/module';
import { NUMBER_SETTING_EQUALS_SQL, settingNumber } from '../core/queries';
import { canonicalFamilyId, FAMILY_AND_MERGED_SQL, getFamily } from '../families/queries';
import { ABSENCE_EPISODE_SQL, FAMILY_CHANGE_WINDOW_SQL, familyChangeTime, getLesson, getSubscription } from '../subscriptions/queries';
import { ASSERT_INVOICE, ASSERT_TASK_PAYMENT, invoiceRows, paymentView, taskPayment } from '../billing/queries';
import { cancelPaidFollowups, completeOpenTasks, createTask, OPEN_FAMILY_SQL } from './service';
import { tasksByDedupe } from './queries';

const WINDOW_MS = 30 * 86_400_000;
const COUNT_SETTING = 'tasks.reschedule_warning_count'; // provisional O16 key; roadmap default 3
const COUNT_DEFAULT = 3;
const MAX_COUNT = 100; // technical read bound, not an approved business threshold
const NO_OPEN_WARNING = `SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM tasks WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND scope='family' AND type_key='early_warning_reschedules' AND status='open' AND deleted_at IS NULL)`;
const overdueKey = (id: string) => `early_warning_overdue:${id}`;
const since = (at: string) => new Date(Date.parse(at) - WINDOW_MS).toISOString();

async function liveFamily(ctx: HandlerCtx, source: string) {
  const db = ctx.env.DB, id = await canonicalFamilyId(db, source), f = await getFamily(db, id);
  if (!f) {
    if (await canonicalFamilyId(db, id) !== id) throw new Error('family merged concurrently; retry');
    return null;
  }
  if (f.anonymized_at) return null;
  ctx.tx.assert(OPEN_FAMILY_SQL, [id]);
  return f;
}

export const onLessonAbsent: EventHandler<'lesson.absent'> = async (event, ctx) => {
  const { env: { DB: db }, tx, now } = ctx, p = event.payload;
  if (p.party !== 'student') return;
  const l = await getLesson(db, p.lessonId), s = await getSubscription(db, p.subscriptionId);
  if (!l || l.subscription_id !== p.subscriptionId || l.status !== 'student_absent' || s?.status !== 'active') return;
  const args = [s.id, now.toISOString()], episode = await db.prepare(ABSENCE_EPISODE_SQL).bind(...args).first<{ episode: string }>();
  if (!episode) return;
  const f = await liveFamily(ctx, s.family_id); if (!f) return;
  tx.assert(`SELECT 1 FROM (${ABSENCE_EPISODE_SQL}) WHERE episode=?3`, [...args, episode.episode]);
  await createTask(db, tx, { scope: 'family', familyId: f.id, subscriptionId: s.id, typeKey: 'early_warning_absence', dueAt: now.toISOString(), assigneeId: f.assignee_id, dedupeKey: `early_warning_absence:${s.id}:${episode.episode}` }, now);
};

export const onLessonScheduleChanged: EventHandler<'lesson.cancelled' | 'lesson.rescheduled'> = async (event, ctx) => {
  const { env: { DB: db }, tx, now } = ctx, p = event.payload;
  if (p.changedByParty !== 'family') return;
  const l = await getLesson(db, p.lessonId);
  if (!l || l.subscription_id !== p.subscriptionId || l.changed_by_party !== 'family' || l.status !== (event.name === 'lesson.cancelled' ? 'cancelled' : 'rescheduled')) return;
  const changedAt = await familyChangeTime(db, l.id);
  if (!changedAt || changedAt <= since(now.toISOString()) || changedAt > now.toISOString()) return;
  const f = await liveFamily(ctx, l.family_id); if (!f) return;
  const threshold = await settingNumber(db, COUNT_SETTING, COUNT_DEFAULT); if (threshold > MAX_COUNT) return;
  // Use the current window, not delivery order or lessons.updated_at (merge changes it).
  const args = [f.id, since(now.toISOString()), now.toISOString(), threshold];
  const current = (await db.prepare(FAMILY_CHANGE_WINDOW_SQL).bind(...args).all<{ id: string; at: string }>()).results;
  // FAMILY_CHANGE_WINDOW_SQL بياخد LIMIT ?4 = threshold، فالطول هو min(عدد التغييرات, العتبة).
  // يعني الشرط ده معناه «أقل من العتبة» — والإنذار بيطلع عند العتبة أو أكتر، مرة واحدة بس (NO_OPEN_WARNING تحت).
  if (current.length < threshold) return;
  const anchor = current[0]!; // newest change in the window: a later change after a closed warning gets a new dedupe key
  if (!await db.prepare(NO_OPEN_WARNING).bind(f.id).first()) return;
  tx.assert(NUMBER_SETTING_EQUALS_SQL, [COUNT_SETTING, COUNT_DEFAULT, threshold]);
  tx.assert(`SELECT COUNT(*) FROM (${FAMILY_CHANGE_WINDOW_SQL}) HAVING COUNT(*)=?4 AND SUM(CASE WHEN id=?5 AND at=?6 THEN 1 ELSE 0 END)=1`, [...args, anchor.id, anchor.at]);
  tx.assert(NO_OPEN_WARNING, [f.id]);
  await createTask(db, tx, { scope: 'family', familyId: f.id, typeKey: 'early_warning_reschedules', dueAt: now.toISOString(), assigneeId: f.assignee_id, dedupeKey: `early_warning_reschedules:${anchor.id}` }, now);
};

// reviewed by ChatGPT and Gemini only, not an independent human review
// Billing owns the overdue fact and the balance. This consumer neither issues invoices nor changes money.
export const onInvoiceOverdue: EventHandler<'invoice.overdue'> = async (event, ctx) => {
  const { env: { DB: db }, tx, now } = ctx, [i] = await invoiceRows(db, [event.payload.invoiceId]);
  if (!i || !['open', 'partial'].includes(i.status) || !Number.isSafeInteger(i.total) || !Number.isSafeInteger(i.allocated) || i.allocated < 0 || i.total <= i.allocated) return;
  const f = await liveFamily(ctx, i.family_id);
  if (!f || await canonicalFamilyId(db, event.payload.familyId) !== f.id) return;
  tx.assert(ASSERT_INVOICE, [i.id, i.family_id, i.currency, i.total, i.status, i.allocated]);
  await createTask(db, tx, { scope: 'family', familyId: f.id, typeKey: 'early_warning_overdue', dueAt: event.at, assigneeId: null, dedupeKey: overdueKey(i.id) }, now);
};

// reviewed by ChatGPT and Gemini only, not an independent human review
export const onPaymentRecorded: EventHandler<'payment.recorded'> = async (event, ctx) => {
  const { env: { DB: db }, tx, now } = ctx, p = await taskPayment(db, event.payload.paymentId);
  if (!p || p.amount !== event.payload.amountMinor || p.currency !== event.payload.currency || !Number.isSafeInteger(p.amount) || p.amount <= 0) return;
  const f = await liveFamily(ctx, p.family_id);
  if (!f || await canonicalFamilyId(db, event.payload.familyId) !== f.id) return;
  tx.assert(ASSERT_TASK_PAYMENT, [p.id, p.family_id, p.amount, p.currency, p.created_at]);
  await cancelPaidFollowups(db, tx, f.id, p.created_at, now);
  const ids = (await paymentView(db, p)).allocations.map(a => a.invoice_id);
  if (ids.length > 50) throw new Error('payment allocation bound exceeded');
  const open = new Set((await tasksByDedupe(db, ids.map(overdueKey))).filter(t => t.status === 'open').map(t => t.dedupe_key));
  const keys: string[] = [];
  for (const i of await invoiceRows(db, ids.filter(id => open.has(overdueKey(id))))) {
    if (i.status !== 'paid' || i.currency !== p.currency || !Number.isSafeInteger(i.total) || i.total < 0 || i.allocated !== i.total || await canonicalFamilyId(db, i.family_id) !== f.id) continue;
    tx.assert(ASSERT_INVOICE, [i.id, i.family_id, i.currency, i.total, i.status, i.allocated]);
    tx.assert("SELECT 1 FROM tasks WHERE dedupe_key=?1 AND status='open' AND deleted_at IS NULL", [overdueKey(i.id)]);
    keys.push(overdueKey(i.id));
  }
  await completeOpenTasks(db, tx, keys, 'invoice_settled', now);
};

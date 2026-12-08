// إشعارات الأعمال — المرحلة الأولى (قرار لجنة 7 ديسمبر 2026): أحداث فورية على الجرس + مهمة نظام.
// المكان الصح للتنبيه: الـhandler بيستهلك حدث نطاق (domain event) أطلقته الوحدة صاحبة الإجراء،
// فالكتابة نفسها بتحصل جوه ترانزاكشن الحدث — يعني التسجيل بعد نجاح العملية، ومفيش patch في شاشة.
// كل مفتاح هنا لازم يتصنّف «مالية/أعمال» في shared/system-notifications.ts (بيتحرس بتست).
import type { EventEnvelope } from '../../contracts/events';
import type { HandlerCtx } from '../../contracts/module';
import { systemAlertInTx } from './system-alert';

const nameOf = async (ctx: HandlerCtx, familyId: string): Promise<string> => {
  // إصلاح 8 ديسمبر 2026: جدول families مفيهوش عمود name — الاسم في parent_name (migrations/0007_families.sql).
  // الاستعلام القديم كان بيرمي «no such column: name» فكل تنبيه على حدث مرتجع/اشتراك موقوف كان بيفضل يعيد المحاولة.
  const row = await ctx.env.DB.prepare('SELECT parent_name FROM families WHERE id = ?1').bind(familyId).first<{ parent_name: string | null }>();
  return row?.parent_name ?? 'أسرة محذوفة';
};
const money = (minor: number, currency: string) => `${(Math.round(minor) / 100).toFixed(2)} ${currency}`;

/** عكس دفعة/مرتجع: الفلوس رجعت، فالدفتر والرصيد محتاجين مراجعة بشرية. */
export const onPaymentRefunded: (e: EventEnvelope<'payment.refunded'>, ctx: HandlerCtx) => Promise<void> = async (event, ctx) => {
  const p = event.payload;
  const name = await nameOf(ctx, p.familyId);
  systemAlertInTx(ctx.tx, {
    dedupeKey: `payment_refunded:${p.paymentId}`,
    title: `اترجّع ${money(p.amountMinor, p.currency)} من دفعة أسرة «${name}» — راجع الدفتر ورصيد الأسرة.`,
    actor: ctx.tx.actor,
    at: ctx.now.toISOString(),
  });
};

/** إيقاف اشتراك أسرة: قرار فوري، ومحتاج مراجعة لو فيه حصص مستحقة أو فلوس مفتوحة. */
export const onSubscriptionStopped: (e: EventEnvelope<'subscription.stopped'>, ctx: HandlerCtx) => Promise<void> = async (event, ctx) => {
  const p = event.payload;
  const name = await nameOf(ctx, p.familyId);
  systemAlertInTx(ctx.tx, {
    dedupeKey: `family_stopped:${p.subscriptionId}`,
    title: `اشتراك أسرة «${name}» اتوقف (السبب: ${p.stopReasonKey}) — راجع الحصص المتبقية والفلوس المفتوحة.`,
    actor: ctx.tx.actor,
    at: ctx.now.toISOString(),
  });
};

/** حضور اتسجل على اشتراك مش شغّال (موقوف أو منتهي): فلوس وحصص على اشتراك ميت. */
export const onLessonOnDeadSubscription: (e: EventEnvelope<'lesson.held'>, ctx: HandlerCtx) => Promise<void> = async (event, ctx) => {
  const p = event.payload;
  const sub = await ctx.env.DB.prepare('SELECT status, family_id FROM subscriptions WHERE id = ?1').bind(p.subscriptionId).first<{ status: string; family_id: string }>();
  if (!sub || (sub.status !== 'stopped' && sub.status !== 'completed' && sub.status !== 'expired')) return;
  const name = await nameOf(ctx, sub.family_id);
  systemAlertInTx(ctx.tx, {
    dedupeKey: `attendance_expired_subscription:${p.lessonId}`,
    title: `حصة اتسجلت على اشتراك ${sub.status === 'stopped' ? 'موقوف' : 'منتهي'} لأسرة «${name}» — راجع الحصة والفلوس.`,
    actor: ctx.tx.actor,
    at: ctx.now.toISOString(),
  });
};

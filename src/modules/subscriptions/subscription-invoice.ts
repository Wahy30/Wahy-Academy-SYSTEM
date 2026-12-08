// متطلب «أدخل اشتراك جاري» (قرار الأب 7 ديسمبر 2026): اشتراك بدايته ماضية لازم يطلع له مستند،
// مش يفضل صفر فواتير. بنعمل **مسودة** بنفس مسار createInvoiceDraft الموجود (مش مسار فوترة جديد)،
// والفترة = شهر من تاريخ البداية، والمبلغ = agreed_amount snapshot من غير أي تناسب تلقائي.
import { ApiError } from '../../contracts/api';
import type { Principal } from '../../contracts/api';
import { addDays } from '../../shared/time';
import { createDraftForPrincipal } from '../billing/draft-handoff';
import { settingNumber } from '../core/queries';
import type { Ctx, Input } from './booking';

/**
 * نهاية الفترة = آخر يوم في شهر البداية. حكم دوت 7 ديسمبر 2026: الفاتورة لازم تغطي **بالظبط** فترة الخدمة
 * اللي بتتباع (١٥–٣٠ نوفمبر)، عشان الإيراد على الإصدار يبقى صح من غير جدول استحقاق.
 */
export function endOfMonth(day: string): string {
  const [y, m] = day.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export interface DraftFacts { subId: string; childId: string; familyId: string; currency: string; amount: number; startDate: string; /** مبلغ بند الخدمة لو الخدمة بدأت نص الشهر (بند خدمة، مش خصم) */ serviceAmount?: number; /** نهاية فترة الفاتورة لو المستخدم اختار مدة أطول من شهر */ periodEnd?: string }

/**
 * مسودة فاتورة فترة البداية. المالك/الأدمن بس (زي إدخال اشتراك ماضي)، والفشل بيرجع استثناء —
 * المستدعي بيحوّله لرسالة صريحة، مش بيسكته.
 */
/**
 * قرار اللجنة 7 ديسمبر 2026 (ب): منع إنشاء المسودة على رأس الفاتورة بقى حارس ذري في `stageDraft`
 * (`invoice-drafts.ts`) — مسودة نشطة أو فاتورة غير ملغية بنفس (أسرة + عملة + فترة متداخلة) = رفض.
 * فحص «مسودة نشطة = تحذير والكمّل» اتشال: التحذير اللي بيسمح بالتكرار هو نفس العيب اللي بنقفله.
 * اللي فاضل هنا: فاتورة صادرة لنفس **الطفل** بفترة متداخلة — رسالة بتسمّي رقم الفاتورة.
 */
async function issuedPeriodGuard(ctx: Ctx, childId: string, start: string, end: string): Promise<void> {
  const issued = await ctx.db.prepare(
    `SELECT i.reference FROM invoice_lines l
       JOIN invoices i ON i.id=l.invoice_id
       JOIN subscriptions s ON s.id=l.subscription_id
      WHERE s.child_id=?1 AND i.deleted_at IS NULL AND l.deleted_at IS NULL AND i.status<>'void'
        AND i.period_start<=?3 AND i.period_end>=?2 LIMIT 1`,
  ).bind(childId, start, end).first<{ reference: string | null }>();
  if (issued) throw new ApiError('conflict', 'فيه فاتورة صادرة (' + (issued.reference ?? 'من غير رقم') + ') بتغطي نفس فترة الاشتراك ده. راجعها بدل ما تعمل فاتورة تانية.', 'duplicate_record', 'period_start');
}

export async function draftForBackdatedSubscription(ctx: Ctx, f: DraftFacts): Promise<{ draft_id: string }> {
  const principal = ctx.auth.principal as Principal;
  if (principal.kind !== 'user') throw new ApiError('forbidden', 'إصدار فاتورة اشتراك جاري للموظفين بس.', 'not_permitted');
  const terms = await settingNumber(ctx.db, 'finance.payment_terms_days', 0);
  const dueDate = addDays(f.startDate, Math.max(0, terms));
  // حكم دوت 7 ديسمبر 2026: تناسب نص الشهر **بند خدمة بمبلغ متناسب**، مش خصم — الخصم للعروض بس،
  // و agreed_amount يفضل مرجع تعاقدي مخزّن في الاشتراك زي ما هو. مفيش أي حساب أيام تلقائي: الرقم من المستخدم.
  const amount = f.serviceAmount ?? f.amount;
  const body: Record<string, unknown> = {
    family_id: f.familyId, period_start: f.startDate, period_end: f.periodEnd ?? endOfMonth(f.startDate),
    invoice_date: f.startDate, due_date: dueDate, currency: f.currency,
    discount: { mode: 'amount', value: 0 },
    lines: [{ subscription_id: f.subId, currency: f.currency, amount, discount: { mode: 'amount', value: 0 } }],
  };
  await issuedPeriodGuard(ctx, f.childId, f.startDate, body.period_end as string);
  // الكتابة على البيلينج من نقطة واحدة في موديول البيلينج نفسه (مراجعة جيميناي v4).
  const r = await createDraftForPrincipal(ctx.db, principal, ctx.now, body);
  return { draft_id: r.draft_id };
}

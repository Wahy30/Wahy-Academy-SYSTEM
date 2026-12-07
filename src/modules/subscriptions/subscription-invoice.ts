// متطلب «أدخل اشتراك جاري» (قرار الأب 7 ديسمبر 2026): اشتراك بدايته ماضية لازم يطلع له مستند،
// مش يفضل صفر فواتير. بنعمل **مسودة** بنفس مسار createInvoiceDraft الموجود (مش مسار فوترة جديد)،
// والفترة = شهر من تاريخ البداية، والمبلغ = agreed_amount snapshot من غير أي تناسب تلقائي.
import { ApiError } from '../../contracts/api';
import type { Principal } from '../../contracts/api';
import { addDays, cairoToday } from '../../shared/time';
import { authorize } from '../../worker/rbac';
import { TxImpl } from '../../worker/tx';
import { def as billingDef } from '../billing/module';
import { createInvoiceDraft } from '../billing/invoice-drafts';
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

export interface DraftFacts { subId: string; familyId: string; currency: string; amount: number; startDate: string; /** مبلغ بند الخدمة لو الخدمة بدأت نص الشهر (بند خدمة، مش خصم) */ serviceAmount?: number; /** نهاية فترة الفاتورة لو المستخدم اختار مدة أطول من شهر */ periodEnd?: string }

/**
 * مسودة فاتورة فترة البداية. المالك/الأدمن بس (زي إدخال اشتراك ماضي)، والفشل بيرجع استثناء —
 * المستدعي بيحوّله لرسالة صريحة، مش بيسكته.
 */
export async function draftForBackdatedSubscription(ctx: Ctx, f: DraftFacts): Promise<string> {
  const principal = ctx.auth.principal as Principal;
  if (principal.kind !== 'user') throw new ApiError('forbidden', 'إصدار فاتورة اشتراك جاري للموظفين بس.', 'not_permitted');
  const auth = authorize(principal, 'billing.recordPayment');
  if (!auth) throw new ApiError('forbidden', 'إصدار فاتورة اشتراك جاري محتاج صلاحية تسجيل المدفوعات. كلّم المالك.', 'not_permitted');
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
  const billing = {
    db: ctx.db, now: ctx.now, auth,
    tx: new TxImpl({ db: ctx.db, module: billingDef, actor: `user:${principal.userId}`, now: () => ctx.now }),
  } as unknown as Parameters<typeof createInvoiceDraft>[0];
  const r = await createInvoiceDraft(billing, body);
  return r.draft_id;
}

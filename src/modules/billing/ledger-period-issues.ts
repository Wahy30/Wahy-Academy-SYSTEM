// قرار أحمد ٧ ديسمبر ٢٠٢٦: فيتو الإقفال على فترة الشهر المطلوب بس. بند في ٢٠٢٥ أو مسودة قديمة
// مينفعش يمنع إقفال ٢٠٢٦. العدّاد العام (issue_count في الـchecklist) بيفضل رقم صحة دفاتر للعرض، مش فيتو.
// تنسيب البند لشهره (حكم الأب ٨:٢٨ ص ٧ ديسمبر): تاريخ **المستند** اللي البند عنه — تاريخ إصدار الفاتورة،
// `paid_at` الدفعة، تاريخ المرتجع/المصروف/فترة المرتب — وتاريخ الترحيل بديل لما مفيش مستند.
// البند اللي تاريخه مش معروف بيفضل يمنع (fail-closed).
import type { Ctx } from './service';
import { conflict } from './validation';

import { tablePeriodCount } from './reconciliation-issues-store';

/** عدد بنود المطابقة اللي تمنع إقفال الفترة دي: اللي منسوبة للفترة + اللي تاريخها مش معروف (fail-closed).
 *  قرار الأب ٧ ديسمبر ٢٠٢٦ (ب): القراءة من جدول `reconciliation_issues` باستعلام واحد بدل ١٣ رحلة D1.
 *  نفس فلتر القايمة بالحرف (المقبول مستبعَد، ومن غير تاريخ بيمنع) — والجدول بيتحدّث مع كل كتابة من الهوك،
 *  وبوّابة الإقفال بتعيد حسابه كامل وتقارنه بالـviews قبل ما تعتمد الرقم. */
export async function periodIssueCount(ctx: Ctx, period: string): Promise<number> {
  return tablePeriodCount(ctx.db, period);
}

/** مسودات القيود اللي في فترة الشهر المطلوب بس (بترحيلها المحاسبي). */
export async function periodDraftJournalCount(ctx: Ctx, period: string): Promise<number> {
  const r = await ctx.db.prepare("SELECT COUNT(*) AS c FROM journal_entries WHERE status='draft' AND substr(posting_date,1,7)=?1").bind(period).first<{ c: number }>();
  if (!r || !Number.isSafeInteger(r.c) || r.c < 0) throw conflict('period draft journal count unavailable', 'invalid_state');
  return r.c;
}

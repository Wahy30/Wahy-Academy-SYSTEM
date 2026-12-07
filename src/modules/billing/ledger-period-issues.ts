// قرار أحمد ٧ ديسمبر ٢٠٢٦: فيتو الإقفال على فترة الشهر المطلوب بس. بند في ٢٠٢٥ أو مسودة قديمة
// مينفعش يمنع إقفال ٢٠٢٦. العدّاد العام (issue_count في الـchecklist) بيفضل رقم صحة دفاتر للعرض، مش فيتو.
// تنسيب البند لشهره (حكم الأب ٨:٢٨ ص ٧ ديسمبر): تاريخ **المستند** اللي البند عنه — تاريخ إصدار الفاتورة،
// `paid_at` الدفعة، تاريخ المرتجع/المصروف/فترة المرتب — وتاريخ الترحيل بديل لما مفيش مستند.
// البند اللي تاريخه مش معروف بيفضل يمنع (fail-closed).
import type { Ctx } from './service';
import { conflict } from './validation';
import { RECONCILIATION_VIEWS } from './ledger-reconciliation';

// تعبير «يوم البند» وشرط الفترة بقوا في ملف واحد مشترك مع قايمة المطابقة (ledger-issue-day.ts):
// العدّاد والقايمة لازم يستخدموا نفس التعبير بالحرف، وإلا الشاشة بتعرض رقم وقايمة مختلفين.
import { issueScopeSql } from './ledger-issue-day';
// عدد واحد لكل view (من غير compound — D1 بيرفض UNION طويل): نفس البند، منسوب لفترته.
const countSql = (view: string) => `SELECT COUNT(*) AS c FROM (${issueScopeSql(view)}) s
  WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a WHERE a.source_type=s.source_type AND a.source_id=s.source_id AND a.issue=s.issue)
  AND (s.issue_day IS NULL OR substr(s.issue_day,1,7)=?1)`;

/** عدد بنود المطابقة اللي تمنع إقفال الفترة دي: اللي منسوبة للفترة + اللي تاريخها مش معروف (fail-closed). */
export async function periodIssueCount(ctx: Ctx, period: string): Promise<number> {
  // رحلة D1 واحدة للعدّادات الـ13 (زي الـchecklist). الكتابة المنافسة بتظهر في نفس اللقطة،
  // فالفيتو بيرفض من الفحص قبل الـcommit — والحارس في الداتابيز يفضل شبكة الأمان الأخيرة.
  const rows = await ctx.db.batch(RECONCILIATION_VIEWS.map((view) => ctx.db.prepare(countSql(view)).bind(period)));
  let sum = 0;
  for (const r of rows) {
    const row = (r.results?.[0] ?? null) as { c: number } | null;
    if (!row || !Number.isSafeInteger(row.c) || row.c < 0) throw conflict('period reconciliation count unavailable', 'invalid_state');
    sum += row.c;
    if (!Number.isSafeInteger(sum)) throw conflict('period reconciliation count exceeds safe integer', 'invalid_state');
  }
  return sum;
}

/** مسودات القيود اللي في فترة الشهر المطلوب بس (بترحيلها المحاسبي). */
export async function periodDraftJournalCount(ctx: Ctx, period: string): Promise<number> {
  const r = await ctx.db.prepare("SELECT COUNT(*) AS c FROM journal_entries WHERE status='draft' AND substr(posting_date,1,7)=?1").bind(period).first<{ c: number }>();
  if (!r || !Number.isSafeInteger(r.c) || r.c < 0) throw conflict('period draft journal count unavailable', 'invalid_state');
  return r.c;
}

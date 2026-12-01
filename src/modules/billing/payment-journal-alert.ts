// Accountant decision Q6: a payment is never blocked when its ledger source is OFF, but it must not stay silently without a journal.
// Daily system alert while any live payment has no posted journal entry. One alert per day (dedupe key), counts only.
import type { DailyHook } from '../../contracts/module';
import { systemAlertStatements } from '../../worker/alerts';

export const PAYMENT_WITHOUT_JOURNAL_SQL="SELECT COUNT(*) AS n FROM payments p WHERE p.kind='payment' AND p.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.source_type='payment' AND j.source_id=p.id AND j.status='posted')";
export const PAYMENT_WITHOUT_JOURNAL_WARNING='الدفعة اتسجلت لكن من غير قيد في الدفتر (مصدر الدفعات مقفول). رحّلها قبل قفل الشهر.';

export const paymentJournalDaily:DailyHook=async ctx=>{
  const db=ctx.env.DB,row=await db.prepare(PAYMENT_WITHOUT_JOURNAL_SQL).first<{n:number}>(),n=row?.n??0;
  if(!n)return;
  await db.batch(systemAlertStatements(db,{dedupeKey:`payment_without_journal:${ctx.today}`,title:`فيه ${n} دفعة من غير قيد في الدفتر — رحّلها من شاشة الدفتر قبل قفل الشهر`,actor:'cron:daily',now:ctx.now}));
};

// شرط واحد مشترك: الإيصال اللي اتصحح نقدًا (cash_correction كامل بإيصاله وقيد مرحّل مربوط بقيد الأصل) مبيتعدّش إيراد ولا أسرة دافعة.
// بيستخدمه payment-facts وإيراد التسويق وتقرير الإعلانات عشان التقارير متختلفش على نفس الشهر. to_credit مش هنا (النقد باقي).
// `posted` = شرط ترحيل قيد التصحيح على alias j (payment-facts بيزوّده بحد الـ cutoff؛ الباقي بالترحيل بس). التصحيح النقدي دايمًا بكامل مبلغ الإيصال (payment-reversals.ts) وواحد لكل إيصال.
export const POSTED_NOW = "j.status='posted' AND j.reversal_of IS NULL";
export function cashCorrectedExists(posted: string, p = 'p'): string {
  return `EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id
   JOIN journal_entries j ON r.journal_id=j.id AND r.id=j.source_id AND r.currency=j.currency AND r.mode='cash_correction' AND j.source_type='payment_reversal' AND j.posting_kind='cash_correction' AND ${posted}
   WHERE r.payment_id=${p}.id AND r.currency=${p}.currency AND r.original_journal_id=(SELECT o.id FROM journal_entries o WHERE o.source_type='payment' AND o.source_id=${p}.id AND o.posting_kind='record' AND o.reversal_of IS NULL AND o.currency=${p}.currency))`;
}

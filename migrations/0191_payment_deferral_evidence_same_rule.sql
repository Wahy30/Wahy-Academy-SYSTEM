-- 0191 (حكم اللجنة ٧ ديسمبر ٢٠٢٦، أغلبية ٢/٣): شرط أدلة الترحيل المؤجل بقى **نفس قاعدة الـtrigger** (0084)،
-- ومحسوب على حالة الوقت اللي الترحيل اتعمل فيه (created_at<=deferral.created_at) مش على حالة النهارده.
-- العيب: الـtrigger بيقبل آخر action على شهر المستند (حتى لو reopen)، والـview كان بيشترط action='close' على شهر المستند
-- نفسه — فطلّع invalid_source + amount_mismatch على دفعة مبلغها مطابق، في حالتين: (أ) مفيش action على شهر المستند،
-- (ب) آخر action عليه reopen. reopen دليل على حالة الفترة مش على إنها كانت مقفولة، فلازم شهر مقفول لاحق يبرر التأجيل.
-- اللمسة: الـview ده بس. مفيش تغيير في trigger 0084 ولا isPeriodLocked ولا ledger-legacy.ts.
DROP VIEW ledger_payment_posting_dates;
CREATE VIEW ledger_payment_posting_dates AS
SELECT p.id AS source_id,(SELECT date(p.paid_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE p.paid_at>=c.start_utc AND p.paid_at<c.end_utc) AS original_date,COALESCE(d.posting_date,(SELECT date(p.paid_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE p.paid_at>=c.start_utc AND p.paid_at<c.end_utc)) AS posting_date,d.id AS deferral_id,d.journal_id AS deferred_journal_id,
 CASE WHEN d.id IS NULL THEN 1 WHEN d.original_date IS (SELECT date(p.paid_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE p.paid_at>=c.start_utc AND p.paid_at<c.end_utc) AND d.reason_code='closed_period_late_receipt'
 AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=d.journal_id AND j.source_type='payment' AND j.source_id=p.id AND j.posting_kind='record' AND j.status='posted' AND j.posting_date=d.posting_date AND j.currency=p.currency AND j.reversal_of IS NULL AND j.created_at=d.created_at AND j.created_by=d.created_by)
 AND (EXISTS(SELECT 1 FROM period_lock_actions c
      WHERE c.action='close' AND c.period>=substr(d.original_date,1,7) AND c.created_at<=d.created_at
        AND c.version=(SELECT x.version FROM period_lock_actions x WHERE x.period=c.period AND x.created_at<=d.created_at ORDER BY x.created_at DESC,x.version DESC LIMIT 1))
    OR EXISTS(SELECT 1 FROM period_locks l WHERE l.period>=substr(d.original_date,1,7) AND l.created_at<=d.created_at))
  AND ((d.period_lock_action_id IS NOT NULL AND EXISTS(SELECT 1 FROM period_lock_actions a
        WHERE a.id=d.period_lock_action_id AND a.period=substr(d.original_date,1,7)
          AND a.version=(SELECT b.version FROM period_lock_actions b WHERE b.period=a.period AND b.created_at<=d.created_at ORDER BY b.created_at DESC,b.version DESC LIMIT 1)))
    OR (d.period_lock_action_id IS NULL AND (EXISTS(SELECT 1 FROM period_locks p2 WHERE p2.period=substr(d.original_date,1,7) AND p2.created_at<=d.created_at)
      OR substr(d.posting_date,1,7) IS (SELECT strftime('%Y-%m',MAX(l.period)||'-01','+1 month') FROM period_lock_actions l
        WHERE l.action='close' AND l.period>=substr(d.original_date,1,7) AND l.created_at<=d.created_at
          AND l.version=(SELECT m.version FROM period_lock_actions m WHERE m.period=l.period AND m.created_at<=d.created_at ORDER BY m.created_at DESC,m.version DESC LIMIT 1))))) THEN 1 ELSE 0 END AS valid
FROM payments p LEFT JOIN payment_posting_deferrals d ON d.payment_id=p.id;

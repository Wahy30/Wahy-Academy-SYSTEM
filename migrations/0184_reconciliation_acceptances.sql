-- 0184: قبول موثّق لبند مطابقة (تسوية بشرية بسبب إلزامي) — أساس طريق التنزيل لبندي
-- amount_mismatch و invalid_source اللي مالهمش أي طريق من الشاشة، واللي بيمنعوا قفل أي شهر للأبد.
-- قرار المنسق ٧ ديسمبر ٢٠٢٦: البند المقبول بيفضل ظاهر في المطابقة (مش بيتمسح) بس مبقاش فيتو على الإقفال،
-- والقبول مسجّل باسم صاحبه وسببه للأبد. مفيش أي تعديل على القيود المرحّلة ولا على أي view من views المطابقة.
CREATE TABLE ledger_reconciliation_acceptances (
  id TEXT PRIMARY KEY NOT NULL,
  source_type TEXT NOT NULL CHECK(length(source_type) BETWEEN 1 AND 64 AND source_type NOT GLOB '*[^a-z0-9_]*'),
  source_id TEXT NOT NULL CHECK(length(source_id) BETWEEN 1 AND 256),
  issue TEXT NOT NULL CHECK(issue IN ('invalid_source','missing','duplicate','orphan','amount_mismatch','unposted_draft','unsupported_source','cancellation_without_receipt','receipt_without_restore','restore_without_receipt')),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 300 AND reason=trim(reason) AND instr(reason,char(10))=0 AND instr(reason,char(13))=0),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
  UNIQUE(source_type,source_id,issue)
);
CREATE TRIGGER ledger_reconciliation_acceptances_no_update BEFORE UPDATE ON ledger_reconciliation_acceptances
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER ledger_reconciliation_acceptances_no_delete BEFORE DELETE ON ledger_reconciliation_acceptances
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
-- نفس حارس الإقفال بالحرف، بس البند المقبول مبقاش بيمنع. نطاق الحارس زي ما هو (legacy + المسودات) — مش بيوسّع.
DROP TRIGGER ledger_period_actions_reconciled;
CREATE TRIGGER ledger_period_actions_reconciled BEFORE INSERT ON period_lock_actions
WHEN NEW.action='close' AND (
  EXISTS(SELECT 1 FROM ledger_legacy_issues i WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a
    WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue))
  OR EXISTS(SELECT 1 FROM journal_entries WHERE status='draft'))
BEGIN SELECT RAISE(ABORT,'ledger_reconciliation_conflict'); END;

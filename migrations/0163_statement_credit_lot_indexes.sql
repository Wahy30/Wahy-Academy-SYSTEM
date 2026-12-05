-- فهارس كشف الحساب والرصيد الدائن (قياس 5 ديسمبر 2026): LOTS_SQL بيدور على (أسرة + عملة)، والرصيد نفسه
-- محسوب في ڤيو credit_balance_lots من credit_ledger — والڤيو مش بيتفهرس، فالفهرس على الجدول اللي تحته:
-- balance = amount + SUM(credit_ledger.amount WHERE origin_id = lot.id)، فالفهرس المهم هو origin_id.
-- الاستعلامات سريعة على بيانات ستيدج الحالية (205 فاتورة) — الفهارس دي تمنع الانحدار لو البيانات كبرت.
CREATE INDEX IF NOT EXISTS idx_credit_ledger_origin ON credit_ledger(origin_id);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_source ON credit_ledger(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_refund_approvals_lot ON refund_approvals(credit_lot_id);
-- كشف الحساب بيسأل: فواتير الأسرة غير المحذوفة، وقيد الإصدار المرحّل لكل فاتورة.
CREATE INDEX IF NOT EXISTS idx_invoices_family_deleted ON invoices(family_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_journal_source_kind ON journal_entries(source_type, source_id, posting_kind, status);

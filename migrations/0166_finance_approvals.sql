-- قرار الأغلبية 6 ديسمبر 2026 (قرار 3 و4 لدور المحاسب): حد المالك + سجل موافقات مستقل.
-- كل عملية من عمليات maker-checker (مرتبات، مصروفات، إشعارات دائنة، مرتجعات) بتاخد صف طلب واحد لكل نسخة،
-- فيه السعر المثبّت ومكافئ الجنيه والحد اللي كان مطبّق وقت الطلب، وبعده صف قرار واحد بسببه ومين اعتمد.
-- الجدولين append-only: مفيش تعديل ولا حذف — السجل هو اللي بيحمي القرار بعد كده.
CREATE TABLE finance_approval_requests (
  id TEXT PRIMARY KEY NOT NULL,
  operation_type TEXT NOT NULL CHECK(operation_type IN ('payroll','expense','credit_note','refund','invoice')),
  operation_id TEXT NOT NULL,
  operation_version INTEGER NOT NULL CHECK(typeof(operation_version)='integer' AND operation_version>=1),
  currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
  amount_minor INTEGER NOT NULL CHECK(typeof(amount_minor)='integer' AND amount_minor>=0),
  egp_rate_scaled INTEGER CHECK(egp_rate_scaled IS NULL OR (typeof(egp_rate_scaled)='integer' AND egp_rate_scaled>0)),
  amount_egp_minor INTEGER NOT NULL CHECK(typeof(amount_egp_minor)='integer' AND amount_egp_minor>=0),
  limit_egp_minor INTEGER NOT NULL CHECK(typeof(limit_egp_minor)='integer' AND limit_egp_minor>=0),
  required_role TEXT NOT NULL CHECK(required_role IN ('owner','admin')),
  prepared_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
  UNIQUE(operation_type, operation_id, operation_version)
);
CREATE INDEX idx_finance_approval_requests_open ON finance_approval_requests(operation_type, operation_id, created_at);
CREATE TABLE finance_approvals (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL UNIQUE REFERENCES finance_approval_requests(id),
  decision TEXT NOT NULL CHECK(decision IN ('approved','rejected')),
  reason_code TEXT,
  reason_text TEXT,
  decided_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*')
);
CREATE TRIGGER finance_approval_requests_no_delete BEFORE DELETE ON finance_approval_requests
BEGIN SELECT RAISE(ABORT,'finance_approval_immutable'); END;
CREATE TRIGGER finance_approval_requests_no_update BEFORE UPDATE ON finance_approval_requests
BEGIN SELECT RAISE(ABORT,'finance_approval_immutable'); END;
CREATE TRIGGER finance_approvals_no_delete BEFORE DELETE ON finance_approvals
BEGIN SELECT RAISE(ABORT,'finance_approval_immutable'); END;
CREATE TRIGGER finance_approvals_no_update BEFORE UPDATE ON finance_approvals
BEGIN SELECT RAISE(ABORT,'finance_approval_immutable'); END;

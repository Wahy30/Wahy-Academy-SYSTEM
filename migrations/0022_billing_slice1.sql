-- Partial Task 9, Billing Slice 1 (A), UNREVIEWED. No production amounts or seeds.
-- Issuing, refunds, discounts, price edits, payment methods and overdue policy deferred.
CREATE TABLE invoices (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id),
  period_start TEXT NOT NULL CHECK (length(period_start)=10 AND date(period_start,'+0 days') IS period_start),
  period_end TEXT NOT NULL CHECK (length(period_end)=10 AND date(period_end,'+0 days') IS period_end AND period_end>period_start),
  due_date TEXT NOT NULL CHECK (length(due_date)=10 AND date(due_date,'+0 days') IS due_date),
  currency TEXT NOT NULL CHECK (currency IN ('USD','EGP')),
  subtotal INTEGER NOT NULL CHECK (typeof(subtotal)='integer' AND subtotal BETWEEN 1 AND 9007199254740991),
  discount_total INTEGER NOT NULL CHECK (typeof(discount_total)='integer' AND discount_total BETWEEN 0 AND subtotal),
  total INTEGER NOT NULL CHECK (typeof(total)='integer' AND total BETWEEN 1 AND 9007199254740991 AND total=subtotal-discount_total),
  status TEXT NOT NULL CHECK (status IN ('open','partial','paid','void')),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  UNIQUE(id,currency)
);
CREATE INDEX idx_invoices_family ON invoices(family_id,id);
CREATE INDEX idx_invoices_due ON invoices(due_date);
CREATE TABLE invoice_lines (
  id TEXT PRIMARY KEY, invoice_id TEXT NOT NULL, subscription_id TEXT NOT NULL REFERENCES subscriptions(id),
  currency TEXT NOT NULL CHECK (currency IN ('USD','EGP')),
  amount INTEGER NOT NULL CHECK (typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  discount_amount INTEGER NOT NULL CHECK (typeof(discount_amount)='integer' AND discount_amount BETWEEN 0 AND amount),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  FOREIGN KEY(invoice_id,currency) REFERENCES invoices(id,currency)
);
CREATE INDEX idx_invoice_lines_invoice ON invoice_lines(invoice_id);
CREATE INDEX idx_invoice_lines_subscription ON invoice_lines(subscription_id);
CREATE TABLE payments (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id),
  kind TEXT NOT NULL CHECK (kind IN ('payment','refund')),
  amount INTEGER NOT NULL CHECK (typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  currency TEXT NOT NULL CHECK (currency IN ('USD','EGP')),
  paid_at TEXT NOT NULL CHECK (length(paid_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',paid_at) IS paid_at),
  -- UUID replay key and optional opaque transaction UUID are hashed, never store raw external refs/card data.
  idempotency_key_hash TEXT NOT NULL UNIQUE CHECK (length(idempotency_key_hash)=64 AND idempotency_key_hash NOT GLOB '*[^0-9a-f]*'),
  request_hash TEXT NOT NULL CHECK (length(request_hash)=64 AND request_hash NOT GLOB '*[^0-9a-f]*'),
  txn_ref_hash TEXT UNIQUE CHECK (txn_ref_hash IS NULL OR (length(txn_ref_hash)=64 AND txn_ref_hash NOT GLOB '*[^0-9a-f]*')),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  UNIQUE(id,currency)
);
CREATE INDEX idx_payments_family ON payments(family_id,id);
CREATE INDEX idx_payments_paid_at ON payments(paid_at);
CREATE TABLE payment_allocations (
  id TEXT PRIMARY KEY, payment_id TEXT NOT NULL, invoice_id TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('USD','EGP')),
  amount INTEGER NOT NULL CHECK (typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
  -- Snapshot of this operation, not a current invoice status, for exact replay.
  invoice_status_after TEXT NOT NULL CHECK (invoice_status_after IN ('partial','paid')),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  UNIQUE(payment_id,invoice_id),
  FOREIGN KEY(payment_id,currency) REFERENCES payments(id,currency),
  FOREIGN KEY(invoice_id,currency) REFERENCES invoices(id,currency)
);
CREATE INDEX idx_allocations_invoice ON payment_allocations(invoice_id);
CREATE TRIGGER billing_payment_live_family BEFORE INSERT ON payments
WHEN NOT EXISTS(SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_family_closed'); END;
CREATE TRIGGER billing_invoice_live_family BEFORE INSERT ON invoices
WHEN NOT EXISTS(SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_family_closed'); END;
-- Independent DB defense against over-allocation, foreign family/currency, or allocation against closed invoice.
CREATE TRIGGER billing_allocation_guard BEFORE INSERT ON payment_allocations
WHEN NOT EXISTS (
  SELECT 1 FROM payments p JOIN invoices i ON i.id=NEW.invoice_id AND i.family_id=p.family_id AND i.currency=p.currency
  WHERE p.id=NEW.payment_id AND p.currency=NEW.currency AND p.kind='payment' AND p.deleted_at IS NULL
    AND i.deleted_at IS NULL AND i.status IN ('open','partial') AND NEW.deleted_at IS NULL
    AND NEW.amount<=p.amount-COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id=p.id AND a.deleted_at IS NULL),0)
    AND NEW.amount<=i.total-COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0)
    AND NEW.invoice_status_after=CASE WHEN NEW.amount=i.total-COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL),0) THEN 'paid' ELSE 'partial' END
)
BEGIN SELECT RAISE(ABORT,'billing_allocation_conflict'); END;

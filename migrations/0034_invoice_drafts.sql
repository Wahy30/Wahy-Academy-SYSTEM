-- Phase C pilot. Unconfirmed, owner to confirm; money logic reviewed by ChatGPT only.
-- Immutable draft snapshots; edit creates a successor. Financial state changes are append-only history.
CREATE TABLE invoice_drafts (
 id TEXT PRIMARY KEY NOT NULL, family_id TEXT NOT NULL REFERENCES families(id), root_id TEXT NOT NULL,
 parent_id TEXT UNIQUE REFERENCES invoice_drafts(id), period_start TEXT NOT NULL CHECK(length(period_start)=10 AND date(period_start,'+0 days') IS period_start),
 period_end TEXT NOT NULL CHECK(length(period_end)=10 AND date(period_end,'+0 days') IS period_end AND period_end>period_start), due_date TEXT NOT NULL CHECK(length(due_date)=10 AND date(due_date,'+0 days') IS due_date),
 currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')), subtotal INTEGER NOT NULL CHECK(typeof(subtotal)='integer' AND subtotal BETWEEN 1 AND 9007199254740991),
 discount_mode TEXT NOT NULL CHECK(discount_mode IN ('amount','bps')), discount_value INTEGER NOT NULL CHECK(typeof(discount_value)='integer' AND discount_value BETWEEN 0 AND 9007199254740991),
 invoice_discount INTEGER NOT NULL CHECK(typeof(invoice_discount)='integer' AND invoice_discount BETWEEN 0 AND 9007199254740991), discount_total INTEGER NOT NULL CHECK(typeof(discount_total)='integer' AND discount_total BETWEEN 0 AND 9007199254740991 AND discount_total>=invoice_discount AND discount_total<subtotal),
 total INTEGER NOT NULL CHECK(typeof(total)='integer' AND total BETWEEN 1 AND 9007199254740991 AND total=subtotal-discount_total),
 cap_bps INTEGER NOT NULL CHECK(typeof(cap_bps)='integer' AND cap_bps BETWEEN 0 AND 10000),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'), updated_at TEXT NOT NULL,
 UNIQUE(id,currency), CHECK((discount_mode='amount' AND discount_value=invoice_discount OR discount_mode='bps' AND discount_value<=10000 AND invoice_discount=((subtotal-discount_total+invoice_discount)/10000)*discount_value+((((subtotal-discount_total+invoice_discount)%10000)*discount_value+5000)/10000))),
 CHECK(discount_total<=(subtotal/10000)*cap_bps+((subtotal%10000)*cap_bps)/10000)
);
CREATE INDEX idx_invoice_drafts_family ON invoice_drafts(family_id);
CREATE INDEX idx_invoice_drafts_root ON invoice_drafts(root_id);
CREATE TABLE invoice_draft_lines (
 id TEXT PRIMARY KEY NOT NULL, draft_id TEXT NOT NULL, subscription_id TEXT NOT NULL REFERENCES subscriptions(id), currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991), discount_mode TEXT NOT NULL CHECK(discount_mode IN ('amount','bps')),
 discount_value INTEGER NOT NULL CHECK(typeof(discount_value)='integer' AND discount_value BETWEEN 0 AND 9007199254740991), line_discount INTEGER NOT NULL CHECK(typeof(line_discount)='integer' AND line_discount BETWEEN 0 AND 9007199254740991 AND line_discount<=amount),
 invoice_discount INTEGER NOT NULL CHECK(typeof(invoice_discount)='integer' AND invoice_discount BETWEEN 0 AND 9007199254740991 AND invoice_discount<=amount-line_discount),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL,
 FOREIGN KEY(draft_id,currency) REFERENCES invoice_drafts(id,currency), UNIQUE(draft_id,subscription_id),
 CHECK((discount_mode='amount' AND discount_value=line_discount OR discount_mode='bps' AND discount_value<=10000 AND line_discount=(amount/10000)*discount_value+(((amount%10000)*discount_value+5000)/10000)))
);
CREATE TABLE invoice_draft_history (
 id TEXT PRIMARY KEY NOT NULL, draft_id TEXT NOT NULL REFERENCES invoice_drafts(id), version INTEGER NOT NULL CHECK(version IN (1,2,3)),
 status TEXT NOT NULL CHECK(status IN ('draft','superseded','cancelled','confirmed','voided','returned')),
 invoice_id TEXT UNIQUE REFERENCES invoices(id), reason_code TEXT CHECK(reason_code IN ('correction','duplicate','service_cancelled','other')),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*'),
 UNIQUE(draft_id,version), CHECK((status='confirmed')=(invoice_id IS NOT NULL)),
 CHECK((status IN ('superseded','cancelled','voided','returned'))=(reason_code IS NOT NULL))
);
CREATE VIEW invoice_draft_state AS SELECT h.* FROM invoice_draft_history h WHERE h.version=(SELECT MAX(x.version) FROM invoice_draft_history x WHERE x.draft_id=h.draft_id);
CREATE TRIGGER billing_draft_insert_guard BEFORE INSERT ON invoice_drafts
WHEN NOT EXISTS(SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_insert_guard_2 BEFORE INSERT ON invoice_drafts
WHEN (NEW.parent_id IS NULL AND NEW.root_id<>NEW.id)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_insert_guard_3 BEFORE INSERT ON invoice_drafts
WHEN (NEW.parent_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM invoice_drafts p JOIN invoice_draft_history h ON h.draft_id=p.id WHERE p.id=NEW.parent_id AND p.root_id=NEW.root_id AND p.family_id=NEW.family_id AND p.currency=NEW.currency AND p.period_start=NEW.period_start AND p.period_end=NEW.period_end AND h.status IN ('superseded','returned') AND h.version=(SELECT MAX(x.version) FROM invoice_draft_history x WHERE x.draft_id=p.id)))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_no_replace BEFORE INSERT ON invoice_drafts
WHEN EXISTS(SELECT 1 FROM invoice_drafts d WHERE d.id=NEW.id OR d.parent_id=NEW.parent_id)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_no_delete BEFORE DELETE ON invoice_drafts BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_only_merge BEFORE UPDATE ON invoice_drafts
WHEN NEW.id IS NOT OLD.id
 OR NEW.root_id IS NOT OLD.root_id
 OR NEW.parent_id IS NOT OLD.parent_id
 OR NEW.period_start IS NOT OLD.period_start
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_only_merge_2 BEFORE UPDATE ON invoice_drafts
WHEN NEW.period_end IS NOT OLD.period_end
 OR NEW.due_date IS NOT OLD.due_date
 OR NEW.currency IS NOT OLD.currency
 OR NEW.subtotal IS NOT OLD.subtotal
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_only_merge_3 BEFORE UPDATE ON invoice_drafts
WHEN NEW.discount_mode IS NOT OLD.discount_mode
 OR NEW.discount_value IS NOT OLD.discount_value
 OR NEW.invoice_discount IS NOT OLD.invoice_discount
 OR NEW.discount_total IS NOT OLD.discount_total
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_only_merge_4 BEFORE UPDATE ON invoice_drafts
WHEN NEW.total IS NOT OLD.total
 OR NEW.cap_bps IS NOT OLD.cap_bps
 OR NEW.created_at IS NOT OLD.created_at
 OR NEW.created_by IS NOT OLD.created_by
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_only_merge_5 BEFORE UPDATE ON invoice_drafts
WHEN NOT EXISTS(SELECT 1 FROM families f WHERE f.id=NEW.family_id AND f.deleted_at IS NULL AND f.merged_into_id IS NULL)
 OR (NEW.family_id<>OLD.family_id AND NOT EXISTS(
 WITH RECURSIVE ancestors(id) AS (SELECT id FROM families WHERE merged_into_id=NEW.family_id UNION SELECT f.id FROM families f JOIN ancestors a ON f.merged_into_id=a.id)
 SELECT 1 FROM ancestors WHERE id=OLD.family_id))
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_line_insert_guard BEFORE INSERT ON invoice_draft_lines
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.draft_id=NEW.draft_id)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_line_insert_guard_2 BEFORE INSERT ON invoice_draft_lines
WHEN (SELECT COUNT(*) FROM invoice_draft_lines l WHERE l.draft_id=NEW.draft_id)>=20
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_line_insert_guard_3 BEFORE INSERT ON invoice_draft_lines
WHEN NOT EXISTS(SELECT 1 FROM invoice_drafts d JOIN subscriptions s ON s.id=NEW.subscription_id WHERE d.id=NEW.draft_id AND d.currency=NEW.currency AND s.family_id=d.family_id AND s.currency=d.currency AND s.deleted_at IS NULL AND s.start_date<d.period_end AND (s.end_date IS NULL OR (s.end_date>d.period_start AND s.end_date>s.start_date)))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_lines_no_replace BEFORE INSERT ON invoice_draft_lines
WHEN EXISTS(SELECT 1 FROM invoice_draft_lines l WHERE l.id=NEW.id OR (l.draft_id=NEW.draft_id AND l.subscription_id=NEW.subscription_id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_lines_no_update BEFORE UPDATE ON invoice_draft_lines BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_lines_no_delete BEFORE DELETE ON invoice_draft_lines BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_history_no_replace BEFORE INSERT ON invoice_draft_history
WHEN EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.id=NEW.id OR (h.draft_id=NEW.draft_id AND h.version=NEW.version) OR h.invoice_id=NEW.invoice_id)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_no_update BEFORE UPDATE ON invoice_draft_history BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_history_no_delete BEFORE DELETE ON invoice_draft_history BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
CREATE TRIGGER billing_draft_history_guard BEFORE INSERT ON invoice_draft_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_parent_guard BEFORE INSERT ON invoice_draft_history
WHEN NOT EXISTS(SELECT 1 FROM invoice_drafts d WHERE d.id=NEW.draft_id)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_version_guard BEFORE INSERT ON invoice_draft_history
WHEN NEW.version NOT IN (1,2,3)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_v1_1 BEFORE INSERT ON invoice_draft_history
WHEN NEW.version=1 AND (NEW.status='draft') IS NOT TRUE
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_v1_2 BEFORE INSERT ON invoice_draft_history
WHEN NEW.version=1 AND (NOT EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.draft_id=NEW.draft_id)) IS NOT TRUE
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_v1_total_1 BEFORE INSERT ON invoice_draft_history
WHEN NEW.version=1 AND NOT EXISTS(SELECT 1 FROM invoice_drafts d WHERE d.id=NEW.draft_id AND d.subtotal=(SELECT SUM(l.amount) FROM invoice_draft_lines l WHERE l.draft_id=d.id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_v1_total_2 BEFORE INSERT ON invoice_draft_history
WHEN NEW.version=1 AND NOT EXISTS(SELECT 1 FROM invoice_drafts d WHERE d.id=NEW.draft_id AND d.invoice_discount=(SELECT SUM(l.invoice_discount) FROM invoice_draft_lines l WHERE l.draft_id=d.id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_v1_total_3 BEFORE INSERT ON invoice_draft_history
WHEN NEW.version=1 AND NOT EXISTS(SELECT 1 FROM invoice_drafts d WHERE d.id=NEW.draft_id AND d.discount_total=(SELECT SUM(l.line_discount+l.invoice_discount) FROM invoice_draft_lines l WHERE l.draft_id=d.id))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_v2_1 BEFORE INSERT ON invoice_draft_history
WHEN NEW.version=2 AND (NEW.status IN ('confirmed','cancelled','superseded')) IS NOT TRUE
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_v2_2 BEFORE INSERT ON invoice_draft_history
WHEN NEW.version=2 AND (EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.draft_id=NEW.draft_id AND h.version=1 AND h.status='draft')) IS NOT TRUE
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_v3_1 BEFORE INSERT ON invoice_draft_history
WHEN NEW.version=3 AND (NEW.status IN ('voided','returned')) IS NOT TRUE
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_history_v3_2 BEFORE INSERT ON invoice_draft_history
WHEN NEW.version=3 AND (EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.draft_id=NEW.draft_id AND h.version=2 AND h.status='confirmed')) IS NOT TRUE
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;

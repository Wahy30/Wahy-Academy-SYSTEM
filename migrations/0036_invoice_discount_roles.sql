-- Owner-approved role distinction; 20% default unconfirmed. Reviewed by ChatGPT only.
-- NULL metadata preserves old snapshots/history; all new draft and confirmation decisions must carry it.
ALTER TABLE invoice_drafts ADD COLUMN standard_cap_bps INTEGER CHECK(standard_cap_bps IS NULL OR (typeof(standard_cap_bps)='integer' AND standard_cap_bps BETWEEN 0 AND 10000));
ALTER TABLE invoice_drafts ADD COLUMN owner_override INTEGER CHECK(owner_override IS NULL OR (typeof(owner_override)='integer' AND owner_override BETWEEN 0 AND 1));
ALTER TABLE invoice_draft_history ADD COLUMN cap_bps INTEGER CHECK(cap_bps IS NULL OR (typeof(cap_bps)='integer' AND cap_bps BETWEEN 0 AND 10000));
ALTER TABLE invoice_draft_history ADD COLUMN standard_cap_bps INTEGER CHECK(standard_cap_bps IS NULL OR (typeof(standard_cap_bps)='integer' AND standard_cap_bps BETWEEN 0 AND 10000));
ALTER TABLE invoice_draft_history ADD COLUMN actor_role TEXT CHECK(actor_role IN ('owner','admin'));
ALTER TABLE invoice_draft_history ADD COLUMN owner_override INTEGER CHECK(owner_override IS NULL OR (typeof(owner_override)='integer' AND owner_override BETWEEN 0 AND 1));
CREATE TRIGGER billing_draft_discount_metadata_immutable BEFORE UPDATE ON invoice_drafts
WHEN NEW.standard_cap_bps IS NOT OLD.standard_cap_bps OR NEW.owner_override IS NOT OLD.owner_override
BEGIN SELECT RAISE(ABORT,'billing_draft_immutable'); END;
-- Replace the old universal cap guard. No view expansion; direct checks on the immutable decision row.
DROP TRIGGER billing_draft_confirm_guard_5;
CREATE TRIGGER billing_draft_discount_role BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('draft','confirmed') AND NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.role=NEW.actor_role AND u.role IN ('owner','admin') AND u.active=1 AND u.deleted_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_discount_standard BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('draft','confirmed') AND (NEW.standard_cap_bps IS NULL OR NEW.standard_cap_bps IS NOT COALESCE((SELECT CASE WHEN json_valid(value_json) THEN CASE WHEN json_type(value_json) IN ('integer','real') AND json_extract(value_json,'$') BETWEEN 0 AND 10000 AND json_extract(value_json,'$')=CAST(json_extract(value_json,'$') AS INTEGER) THEN CAST(json_extract(value_json,'$') AS INTEGER) ELSE -1 END ELSE -1 END FROM settings WHERE key='finance.invoice_discount_cap_bps' AND deleted_at IS NULL),2000))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_discount_owner_setting BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('draft','confirmed') AND COALESCE((SELECT CASE WHEN json_valid(value_json) THEN CASE WHEN json_type(value_json) IN ('integer','real') AND json_extract(value_json,'$') BETWEEN 0 AND 10000 AND json_extract(value_json,'$')=CAST(json_extract(value_json,'$') AS INTEGER) THEN CAST(json_extract(value_json,'$') AS INTEGER) ELSE -1 END ELSE -1 END FROM settings WHERE key='finance.invoice_discount_owner_cap_bps' AND deleted_at IS NULL),10000)<0
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_discount_applied_cap BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('draft','confirmed') AND (NEW.cap_bps IS NULL OR NEW.cap_bps IS NOT CASE WHEN NEW.actor_role='owner' THEN COALESCE((SELECT CASE WHEN json_valid(value_json) THEN CASE WHEN json_type(value_json) IN ('integer','real') AND json_extract(value_json,'$') BETWEEN 0 AND 10000 AND json_extract(value_json,'$')=CAST(json_extract(value_json,'$') AS INTEGER) THEN CAST(json_extract(value_json,'$') AS INTEGER) ELSE -1 END ELSE -1 END FROM settings WHERE key='finance.invoice_discount_owner_cap_bps' AND deleted_at IS NULL),10000) ELSE NEW.standard_cap_bps END)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_discount_bound BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('draft','confirmed') AND NOT EXISTS(SELECT 1 FROM invoice_drafts d WHERE d.id=NEW.draft_id AND d.discount_total<=(d.subtotal/10000)*NEW.cap_bps+((d.subtotal%10000)*NEW.cap_bps)/10000)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_discount_override BEFORE INSERT ON invoice_draft_history
WHEN NEW.status IN ('draft','confirmed') AND NOT EXISTS(SELECT 1 FROM invoice_drafts d WHERE d.id=NEW.draft_id AND NEW.owner_override=(d.discount_total>(d.subtotal/10000)*NEW.standard_cap_bps+((d.subtotal%10000)*NEW.standard_cap_bps)/10000))
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_discount_snapshot BEFORE INSERT ON invoice_draft_history
WHEN NEW.status='draft' AND NOT EXISTS(SELECT 1 FROM invoice_drafts d WHERE d.id=NEW.draft_id AND d.created_by=NEW.created_by AND d.cap_bps=NEW.cap_bps AND d.standard_cap_bps=NEW.standard_cap_bps AND d.owner_override=NEW.owner_override)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
CREATE TRIGGER billing_draft_discount_terminal_metadata BEFORE INSERT ON invoice_draft_history
WHEN NEW.status NOT IN ('draft','confirmed') AND (NEW.cap_bps IS NOT NULL OR NEW.standard_cap_bps IS NOT NULL OR NEW.actor_role IS NOT NULL OR NEW.owner_override IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;

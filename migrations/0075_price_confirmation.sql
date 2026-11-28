-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Money logic reviewed by ChatGPT and Gemini only, not an independent human review.
-- Existing and future seed rows start unconfirmed. Confirmation is a single irreversible transition.
ALTER TABLE price_list ADD COLUMN confirmed_by TEXT REFERENCES users(id);
ALTER TABLE price_list ADD COLUMN confirmed_at TEXT;
CREATE INDEX idx_price_list_confirmed_by ON price_list(confirmed_by);
CREATE TRIGGER billing_price_confirmation_insert BEFORE INSERT ON price_list
WHEN NEW.confirmed_by IS NOT NULL OR NEW.confirmed_at IS NOT NULL OR EXISTS(
 SELECT 1 FROM price_list p WHERE p.confirmed_at IS NOT NULL AND (p.id=NEW.id OR
 (p.deleted_at IS NULL AND NEW.deleted_at IS NULL AND p.package_id=NEW.package_id AND p.currency=NEW.currency AND p.effective_from=NEW.effective_from)))
BEGIN SELECT RAISE(ABORT,'billing_price_confirmation_conflict'); END;
CREATE TRIGGER billing_price_confirmed_no_update BEFORE UPDATE ON price_list
WHEN OLD.confirmed_by IS NOT NULL OR OLD.confirmed_at IS NOT NULL OR EXISTS(
 SELECT 1 FROM price_list p WHERE p.id<>OLD.id AND p.confirmed_at IS NOT NULL AND (p.id=NEW.id OR
 (p.deleted_at IS NULL AND NEW.deleted_at IS NULL AND p.package_id=NEW.package_id AND p.currency=NEW.currency AND p.effective_from=NEW.effective_from)))
BEGIN SELECT RAISE(ABORT,'billing_price_confirmation_immutable'); END;
CREATE TRIGGER billing_price_confirmation_transition BEFORE UPDATE ON price_list
WHEN OLD.confirmed_by IS NULL AND OLD.confirmed_at IS NULL AND (NEW.confirmed_by IS NOT NULL OR NEW.confirmed_at IS NOT NULL) AND (
 NEW.confirmed_by IS NULL OR NEW.confirmed_at IS NULL OR OLD.deleted_at IS NOT NULL OR NEW.deleted_at IS NOT NULL OR
 typeof(NEW.confirmed_at)<>'text' OR strftime('%Y-%m-%dT%H:%M:%fZ',NEW.confirmed_at) IS NOT NEW.confirmed_at OR NEW.updated_at IS NOT NEW.confirmed_at OR
 NEW.id IS NOT OLD.id OR NEW.package_id IS NOT OLD.package_id OR NEW.currency IS NOT OLD.currency OR NEW.amount IS NOT OLD.amount OR
 NEW.effective_from IS NOT OLD.effective_from OR NEW.created_at IS NOT OLD.created_at OR NEW.created_by IS NOT OLD.created_by OR
 NOT EXISTS(SELECT 1 FROM users u WHERE u.id=NEW.confirmed_by AND u.role='owner' AND u.active=1 AND u.deleted_at IS NULL))
BEGIN SELECT RAISE(ABORT,'billing_price_confirmation_conflict'); END;
CREATE TRIGGER billing_price_confirmed_no_delete BEFORE DELETE ON price_list
WHEN OLD.confirmed_by IS NOT NULL OR OLD.confirmed_at IS NOT NULL
BEGIN SELECT RAISE(ABORT,'billing_price_confirmation_immutable'); END;

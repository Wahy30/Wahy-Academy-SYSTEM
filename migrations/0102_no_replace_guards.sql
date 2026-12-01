-- Gemini security review (module 5, finding 2; verified in code before acting): audit_log, audit_redactions,
-- stage_history, teacher_suspensions and payment_requests had UPDATE/DELETE guards but no BEFORE INSERT duplicate-key
-- guard. SQLite REPLACE may delete without firing DELETE triggers (recursive_triggers off), so a rogue
-- INSERT OR REPLACE with an existing id/unique key could silently overwrite immutable history.
-- No writer in src/ uses OR REPLACE on these tables (plain INSERT only), so fresh rows are unaffected.
CREATE TRIGGER core_audit_log_no_replace BEFORE INSERT ON audit_log
WHEN EXISTS(SELECT 1 FROM audit_log x WHERE x.id=NEW.id)
BEGIN SELECT RAISE(ABORT,'core_audit_immutable'); END;
CREATE TRIGGER core_audit_redactions_no_replace BEFORE INSERT ON audit_redactions
WHEN EXISTS(SELECT 1 FROM audit_redactions x WHERE x.id=NEW.id)
BEGIN SELECT RAISE(ABORT,'core_audit_immutable'); END;
-- Chain-key leg mirrors the partial uq_stage_history_chain index (0008): merged and deleted rows stay out of the chain keyspace so a merge move never aborts the merge line. The id leg stays unconditional (no id reuse, ever).
CREATE TRIGGER core_stage_history_no_replace BEFORE INSERT ON stage_history
WHEN EXISTS(SELECT 1 FROM stage_history x WHERE x.id=NEW.id OR (x.family_id=NEW.family_id AND x.merged_from_family_id IS NULL AND x.deleted_at IS NULL AND COALESCE(x.prev_id,'')=COALESCE(NEW.prev_id,'')))
BEGIN SELECT RAISE(ABORT,'core_stage_history_immutable'); END;
CREATE TRIGGER core_teacher_suspensions_no_replace BEFORE INSERT ON teacher_suspensions
WHEN EXISTS(SELECT 1 FROM teacher_suspensions x WHERE x.id=NEW.id)
BEGIN SELECT RAISE(ABORT,'core_teacher_suspension_immutable'); END;
CREATE TRIGGER billing_payment_requests_no_replace BEFORE INSERT ON payment_requests
WHEN EXISTS(SELECT 1 FROM payment_requests x WHERE x.id=NEW.id OR x.idempotency_key_hash=NEW.idempotency_key_hash OR (NEW.confirmed_payment_id IS NOT NULL AND x.confirmed_payment_id=NEW.confirmed_payment_id))
BEGIN SELECT RAISE(ABORT,'billing_payment_request_immutable'); END;

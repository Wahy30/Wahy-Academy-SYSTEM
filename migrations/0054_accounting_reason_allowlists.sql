-- A20 fixed operation-specific reasons for new rows only. Existing rows are never rewritten.
-- Agreed by engineer, ChatGPT and Main; 011 reviews code only. Unconfirmed by owner.
CREATE TRIGGER billing_expense_reason_allowed BEFORE INSERT ON expense_history
WHEN (CASE NEW.status WHEN 'draft' THEN NEW.reason_code IS NULL WHEN 'cancelled' THEN NEW.reason_code IN ('correction','duplicate','expense_cancelled','retired_category') WHEN 'voided' THEN NEW.reason_code IN ('correction','duplicate','expense_cancelled') WHEN 'confirmed' THEN NEW.reason_code IS NULL OR NEW.reason_code='late_expense' ELSE 0 END) IS NOT TRUE
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
CREATE TRIGGER billing_payroll_reason_allowed BEFORE INSERT ON payroll_history
WHEN (CASE NEW.status WHEN 'draft' THEN NEW.reason_code IS NULL WHEN 'cancelled' THEN NEW.reason_code IN ('correction','duplicate','incorrect_calculation','retired_category') WHEN 'voided' THEN NEW.reason_code IN ('correction','duplicate','incorrect_calculation') WHEN 'confirmed' THEN NEW.reason_code IS NULL OR NEW.reason_code='late_salary' ELSE 0 END) IS NOT TRUE
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
CREATE TRIGGER billing_ad_spend_entry_reason_allowed BEFORE INSERT ON ad_spend_entries
WHEN (CASE WHEN NEW.kind='base' THEN NEW.reason_code IS NULL WHEN NEW.kind='adjustment' AND NEW.source='manual' THEN NEW.reason_code IN ('correction','recording_error','platform_credit') WHEN NEW.kind='adjustment' AND NEW.source='api' THEN NEW.reason_code='platform_restatement' ELSE 0 END) IS NOT TRUE
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;
CREATE TRIGGER billing_ad_spend_posting_reason_allowed BEFORE INSERT ON ad_spend_postings
WHEN NEW.reason_code IS NOT NULL AND NEW.reason_code NOT IN ('late_restatement','late_ad_spend')
BEGIN SELECT RAISE(ABORT,'billing_ad_spend_conflict'); END;

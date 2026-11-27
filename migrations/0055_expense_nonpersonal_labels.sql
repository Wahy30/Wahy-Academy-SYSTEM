-- P01: controlled nonpersonal expense labels; no historical row updates.
-- New draft snapshots accept only fixed labels and an optional internal reference bound to the expense ID.
CREATE TRIGGER billing_expense_labels_allowed BEFORE INSERT ON expense_history
WHEN NEW.status='draft' AND (NEW.payee_label NOT IN ('software_provider','advertising_platform','marketing_provider','training_provider','telecom_provider','financial_provider','government_entity','operational_supplier','charity_organization') OR NEW.description NOT IN ('software_subscription','hosting_service','advertising_cost','content_production','design_service','training_cost','communication_cost','transaction_fees','tax_payment','equipment_purchase','operational_service','charitable_expense')
 OR (NEW.receipt_ref IS NOT NULL AND NOT (NEW.receipt_ref IS ('receipt_'||NEW.expense_id) AND length(NEW.expense_id)=26 AND substr(NEW.expense_id,1,1) GLOB '[0-7]' AND NEW.expense_id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*')))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
-- Preserve the complete financial facts on transitions. For historic free-text metadata, the only
-- admissible change is deterministic suppression in the NEW row; the previous row stays immutable.
DROP TRIGGER billing_expense_history_facts;
CREATE TRIGGER billing_expense_history_facts BEFORE INSERT ON expense_history
WHEN NEW.status<>'draft' AND NOT EXISTS(SELECT 1 FROM expense_history h WHERE h.expense_id=NEW.expense_id AND h.version=NEW.version-1
 AND (h.category_code,h.currency,h.amount,h.expense_date) IS (NEW.category_code,NEW.currency,NEW.amount,NEW.expense_date)
 AND NEW.payee_label IS CASE WHEN h.payee_label IN ('software_provider','advertising_platform','marketing_provider','training_provider','telecom_provider','financial_provider','government_entity','operational_supplier','charity_organization') THEN h.payee_label ELSE 'legacy_payee' END
 AND NEW.description IS CASE WHEN h.description IN ('software_subscription','hosting_service','advertising_cost','content_production','design_service','training_cost','communication_cost','transaction_fees','tax_payment','equipment_purchase','operational_service','charitable_expense') THEN h.description ELSE 'legacy_description' END
 AND NEW.receipt_ref IS CASE WHEN h.receipt_ref IS ('receipt_'||h.expense_id) AND length(h.expense_id)=26 AND substr(h.expense_id,1,1) GLOB '[0-7]' AND h.expense_id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*' THEN h.receipt_ref ELSE NULL END)
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;

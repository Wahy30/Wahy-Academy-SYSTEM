-- t21 inherited finding: an expense creator or last editor could confirm the expense themselves.
-- Fail closed at the database: a confirm history row whose actor is the expense creator or the
-- current draft's author aborts. Sole-owner exception stays OFF in application code
-- (SOLE_OWNER_SELF_APPROVAL in ledger-common); this trigger deliberately has no exception path.
CREATE TRIGGER billing_expense_confirm_maker_checker BEFORE INSERT ON expense_history
BEGIN
  SELECT RAISE(ABORT,'billing_expense_confirm_maker_checker')
  WHERE NEW.status='confirmed'
  AND (NEW.created_by=(SELECT e.created_by FROM expenses e WHERE e.id=NEW.expense_id)
    OR NEW.created_by=(SELECT h.created_by FROM expense_history h WHERE h.expense_id=NEW.expense_id AND h.version=NEW.version-1 AND h.status='draft'));
END;

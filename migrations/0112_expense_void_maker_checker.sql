-- Tip review (6:18 relay via the parent; ruling 6:36): voidExpense had no distinct-actor
-- guard and no database trigger covered 'voided' rows (0109 fires on 'confirmed' only).
-- Ruling: the confirmer (author of the confirmed row) cannot void the expense; the creator
-- MAY void. No exception path; SOLE_OWNER_SELF_APPROVAL stays OFF in application code.

CREATE TRIGGER billing_expense_void_maker_checker BEFORE INSERT ON expense_history
BEGIN
  SELECT RAISE(ABORT,'billing_expense_void_maker_checker')
  WHERE NEW.status='voided'
  AND NEW.created_by=(SELECT h.created_by FROM expense_history h WHERE h.expense_id=NEW.expense_id AND h.version=NEW.version-1 AND h.status='confirmed');
END;

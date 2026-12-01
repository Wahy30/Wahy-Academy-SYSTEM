-- M11: monthly reconciliation of a cash-type account (statement balance vs ledger balance). Append-only history; a newer row supersedes.
CREATE TABLE account_reconciliations (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES ledger_accounts(id),
  currency TEXT NOT NULL CHECK(currency IN ('USD','EGP')),
  period TEXT NOT NULL CHECK(length(period)=7 AND date(period||'-01','+0 days') IS period||'-01'),
  statement_balance INTEGER NOT NULL CHECK(typeof(statement_balance)='integer'),
  ledger_balance INTEGER NOT NULL CHECK(typeof(ledger_balance)='integer'),
  difference INTEGER NOT NULL CHECK(typeof(difference)='integer' AND difference=statement_balance-ledger_balance),
  reconciled INTEGER NOT NULL CHECK(reconciled IN (0,1) AND (reconciled=1)=(difference=0)),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL CHECK(created_by GLOB 'user:?*')
);
CREATE INDEX idx_account_reconciliations_lookup ON account_reconciliations(period,account_id,currency,id);
CREATE TRIGGER billing_account_reconciliations_no_update BEFORE UPDATE ON account_reconciliations
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER billing_account_reconciliations_no_delete BEFORE DELETE ON account_reconciliations
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
-- Gemini module 5 review: INSERT OR REPLACE bypasses no_update/no_delete on D1 (REPLACE deletes fire no triggers). Historical reconciliation rows stay put.
CREATE TRIGGER billing_account_reconciliations_no_replace BEFORE INSERT ON account_reconciliations
WHEN EXISTS(SELECT 1 FROM account_reconciliations x WHERE x.id=NEW.id)
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;

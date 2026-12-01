-- Codex review on PR #24: the FX reference rate must persist with the conversion. convertCurrency replays by
-- conversion_id; without a stored rate a newer rate recorded between calls changes the EGP clearing line and the
-- replay aborts on 'journal source conflicts with existing posting'. One row per conversion, append-only.
CREATE TABLE fx_conversion_rates (
  conversion_id TEXT PRIMARY KEY NOT NULL,
  reference_rate_id TEXT NOT NULL REFERENCES exchange_rates(id),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE TRIGGER fx_conversion_rates_no_update BEFORE UPDATE ON fx_conversion_rates BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER fx_conversion_rates_no_delete BEFORE DELETE ON fx_conversion_rates BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;
CREATE TRIGGER fx_conversion_rates_no_replace BEFORE INSERT ON fx_conversion_rates
WHEN EXISTS(SELECT 1 FROM fx_conversion_rates x WHERE x.conversion_id=NEW.conversion_id AND x.reference_rate_id<>NEW.reference_rate_id)
BEGIN SELECT RAISE(ABORT,'ledger_immutable'); END;

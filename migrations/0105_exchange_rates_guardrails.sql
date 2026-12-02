-- t21: backstop for exchange_rates inserts — bounded scaled rate (5..500 major) and
-- non-empty provenance (source/status) on every new row. Existing rows untouched.
CREATE TRIGGER billing_exchange_rates_insert_guard
BEFORE INSERT ON exchange_rates
FOR EACH ROW
WHEN NEW.rate_scaled < 5000000
  OR NEW.rate_scaled > 500000000
  OR NEW.source IS NULL
  OR length(trim(NEW.source)) = 0
  OR NEW.status IS NULL
  OR length(trim(NEW.status)) = 0
BEGIN
  SELECT RAISE(ABORT, 'billing_exchange_rate_invalid_or_missing_provenance');
END;

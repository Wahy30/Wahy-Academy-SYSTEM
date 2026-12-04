-- تدقيق ٣٠ M2: حدود السعر حسب الاتجاه — USD→EGP (٥..٥٠٠ جنيه للدولار) زي ما هي،
-- وEGP→USD بحدوده العكسية (٠٫٠٠٢..٠٫٢ دولار للجنيه، شامل الطرفين). الصفوف الحالية مبتتلمسش.
DROP TRIGGER IF EXISTS billing_exchange_rates_insert_guard;
CREATE TRIGGER billing_exchange_rates_insert_guard
BEFORE INSERT ON exchange_rates
FOR EACH ROW
WHEN (NEW.from_currency = 'USD' AND NEW.to_currency = 'EGP' AND (NEW.rate_scaled < 5000000 OR NEW.rate_scaled > 500000000))
  OR (NEW.from_currency = 'EGP' AND NEW.to_currency = 'USD' AND (NEW.rate_scaled < 2000 OR NEW.rate_scaled > 200000))
  OR NEW.source IS NULL
  OR length(trim(NEW.source)) = 0
  OR NEW.status IS NULL
  OR length(trim(NEW.status)) = 0
BEGIN
  SELECT RAISE(ABORT, 'billing_exchange_rate_invalid_or_missing_provenance');
END;

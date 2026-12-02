-- M43/M44: automatic and manual FX rates. Append-only stays: new columns only, no UPDATE/DELETE ever.
-- status: accepted (auto, validated), held (failed a check, not usable), manual (owner entry), carried (previous rate carried forward, see carried_from_date).
ALTER TABLE exchange_rates ADD COLUMN source TEXT NOT NULL DEFAULT 'manual_legacy';
ALTER TABLE exchange_rates ADD COLUMN status TEXT NOT NULL DEFAULT 'accepted' CHECK(status IN ('accepted','held','manual','carried'));
ALTER TABLE exchange_rates ADD COLUMN fetched_at TEXT;
ALTER TABLE exchange_rates ADD COLUMN raw TEXT CHECK(raw IS NULL OR length(raw)<=4000);
ALTER TABLE exchange_rates ADD COLUMN carried_from_date TEXT;
ALTER TABLE exchange_rates ADD COLUMN supersedes_id TEXT;
ALTER TABLE exchange_rates ADD COLUMN reference TEXT CHECK(reference IS NULL OR length(reference)<=500);
CREATE INDEX idx_exchange_rates_usable ON exchange_rates(from_currency,to_currency,effective_date,id) WHERE status<>'held';

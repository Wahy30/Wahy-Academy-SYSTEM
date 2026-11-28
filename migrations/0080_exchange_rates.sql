-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- reviewed by ChatGPT and Gemini only, not an independent human review
-- Reference data only: rate_scaled/rate_scale target major units per one source major unit.
CREATE TABLE exchange_rates (
  id TEXT PRIMARY KEY NOT NULL,
  from_currency TEXT NOT NULL CHECK(from_currency IN ('USD','EGP')),
  to_currency TEXT NOT NULL CHECK(to_currency IN ('USD','EGP') AND to_currency<>from_currency),
  effective_date TEXT NOT NULL CHECK(length(effective_date)=10 AND effective_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND substr(effective_date,1,4)>='0100' AND date(effective_date,'+0 days') IS effective_date),
  rate_scaled INTEGER NOT NULL CHECK(typeof(rate_scaled)='integer' AND rate_scaled BETWEEN 1 AND 9007199254740991),
  rate_scale INTEGER NOT NULL DEFAULT 1000000 CHECK(rate_scale=1000000),
  idempotency_key_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE INDEX idx_exchange_rates_pair_date ON exchange_rates(from_currency,to_currency,effective_date,id);
CREATE TRIGGER billing_exchange_rates_no_update BEFORE UPDATE ON exchange_rates
BEGIN SELECT RAISE(ABORT,'billing_exchange_rate_immutable'); END;
CREATE TRIGGER billing_exchange_rates_no_delete BEFORE DELETE ON exchange_rates
BEGIN SELECT RAISE(ABORT,'billing_exchange_rate_immutable'); END;
CREATE TRIGGER billing_exchange_rates_no_replace BEFORE INSERT ON exchange_rates
WHEN EXISTS(SELECT 1 FROM exchange_rates WHERE id=NEW.id OR idempotency_key_hash=NEW.idempotency_key_hash)
BEGIN SELECT RAISE(ABORT,'billing_exchange_rate_conflict'); END;

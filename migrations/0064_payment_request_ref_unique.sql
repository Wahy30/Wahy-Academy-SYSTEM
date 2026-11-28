-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Keep non-null references reserved across pending, rejected and confirmed requests.
-- Existing duplicates intentionally fail migration; no historical rows are rewritten.
CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_requests_txn_ref_unique ON payment_requests(txn_ref_hash) WHERE txn_ref_hash IS NOT NULL;

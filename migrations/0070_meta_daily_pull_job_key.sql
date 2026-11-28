-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Idempotent scheduled key, no new spend table. Failed/missing jobs remain recorded.
CREATE UNIQUE INDEX idx_jobs_meta_daily_account_date ON jobs(json_extract(payload_json,'$.account'),json_extract(payload_json,'$.date'))
WHERE type='meta.pullDailySpend' AND json_valid(payload_json)=1;

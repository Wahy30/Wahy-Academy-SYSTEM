// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Existing every5m threshold from base 4ec0f21; daily threshold from T11-05 e4f76ad.
export const CRON_STALE_AFTER_MS={
  every5m:2*60*60*1000,
  daily:26*60*60*1000
} as const;

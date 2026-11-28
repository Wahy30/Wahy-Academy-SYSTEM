export interface Env {
  DB: D1Database;
  // مفيش R2 (CLAUDE.md v2.2 — قاعدة «مجاني بس، من غير كارت»).
  APP_ENV: 'local' | 'staging' | 'production';
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Native Workers AI binding, no API credential in D1 or the browser. Deployment opt-ins are absent by default.
  AI?: { run(model: string, inputs: { prompt: string; max_tokens: number }): Promise<unknown> };
  OLD_CHAT_REAL_ENABLED?: string;
  OLD_CHAT_FREE_PLAN_CONFIRMED?: string;
  /**
   * مفتاح تشفير أسرار الـ 2FA (AES-GCM، ٣٢ بايت base64url). secret بس: `wrangler secret put TOTP_ENC_KEY`.
   * لو مش متظبط: دخول المالك والإدارة بيقفل (fail closed).
   */
  TOTP_ENC_KEY?: string;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Separate deployment key; never use the TOTP key or store this key in D1.
  INTEGRATION_ENC_KEY?: string;
  META_LIVE_READ_ENABLED?: string;
  META_LIVE_PULL_ENABLED?: string;
  META_GRAPH_VERSION?: string;
  META_CONVERSATION_ACTION?: string;
  META_LEAD_ACTION?: string;
  META_ACTION_ATTRIBUTION_WINDOWS?: string;
  META_ACTION_REPORT_TIME?: string;
  /** Backup-to-Drive OAuth (T02-07). Live only when APP_ENV is staging/production and BACKUP_DRIVE_ENABLED='true'. */
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_REFRESH_TOKEN?: string;
  GOOGLE_DRIVE_FOLDER_ID?: string;
  BACKUP_DRIVE_ENABLED?: string;
}

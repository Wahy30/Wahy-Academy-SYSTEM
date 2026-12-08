export interface Env {
  DB: D1Database;
  // مفيش R2 (CLAUDE.md v2.2 — قاعدة «مجاني بس، من غير كارت»).
  /** P10: pepper هاش سجل الكبت (base64، ٣٢ بايت). اختياري لحد ما المالك يضبطه كـ secret. */
  SUPPRESSION_PEPPER?: string;
  APP_ENV: 'local' | 'staging' | 'production';
  /**
   * أسماء معفية من التحقق بخطوتين — **ستيدج بس**، ومفصولة بفواصل. مصدرها `[env.staging.vars]` في wrangler.toml،
   * وممنوع تظهر في vars الإنتاج (حارس `mfa-exempt-config.test.ts` بيفشل لو ظهرت).
   */
  MFA_STAGING_EXEMPT?: string;
  // Fail-closed staging outbound guard (see src/integrations/outbound-guard.ts): absent = every real third-party call blocked on staging.
  STAGING_OUTBOUND_ENABLED?: string;
  /** short git sha للـ build، بيتحط وقت الـ deploy (`--var BUILD_SHA:...`) وبيظهر في /api/health. مش سر. */
  BUILD_SHA?: string;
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
  // Ahmed 29 Nov 2026: Google Drive backup copy (wrangler secret only). BACKUP_ENC_KEY = 32 bytes base64url; files are always encrypted.
  GDRIVE_CLIENT_ID?: string;
  GDRIVE_CLIENT_SECRET?: string;
  GDRIVE_REFRESH_TOKEN?: string;
  GDRIVE_FOLDER_ID?: string;
  BACKUP_ENC_KEY?: string;
}

export interface Env {
  DB: D1Database;
  // مفيش R2 (CLAUDE.md v2.2 — قاعدة «مجاني بس، من غير كارت»).
  APP_ENV: 'local' | 'staging' | 'production';
  /**
   * مفتاح تشفير أسرار الـ 2FA (AES-GCM، ٣٢ بايت base64url). secret بس: `wrangler secret put TOTP_ENC_KEY`.
   * لو مش متظبط: دخول المالك والإدارة بيقفل (fail closed).
   */
  TOTP_ENC_KEY?: string;
}

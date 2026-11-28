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
}

export interface Env {
  DB: D1Database;
  // مفيش R2 (CLAUDE.md v2.2 — قاعدة «مجاني بس، من غير كارت»).
  APP_ENV: 'local' | 'staging' | 'production';
}

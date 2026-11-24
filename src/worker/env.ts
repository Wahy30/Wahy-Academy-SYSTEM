export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  APP_ENV: 'local' | 'staging' | 'production';
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const BACKUP_EXPORT_JOB = 'backup.driveExport';
/** Read page per SELECT inside a batch; a batch loops pages until one full upload chunk is built. */
export const BACKUP_PAGE_ROWS = 100;
/** Drive resumable uploads require non-final chunks to be multiples of 256 KiB. */
export const BACKUP_CHUNK_BYTES = 262144;
/** Tables never exported: external-service credential stores, sessions/tokens, and pure infra queues. */
export const BACKUP_EXCLUDED_TABLES: readonly string[] = [
  'integration_credentials',
  'api_tokens',
  'user_sessions',
  'login_attempts',
  'tx_guards',
  'jobs',
  'events',
  'event_handlers_done',
  'audit_log',
  'audit_redactions',
  'notification_queue',
  'billing_0024_allocations_copy',
  'billing_0024_requests_copy',
  'settings_change_history_0027',
  'backup_exports',
];

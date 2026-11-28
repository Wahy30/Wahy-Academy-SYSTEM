-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- reviewed by engineer only, not an independent human review
-- T02-07: record of completed Google Drive backup exports (one row per finished file).
CREATE TABLE backup_exports (
 id TEXT PRIMARY KEY NOT NULL,
 day TEXT NOT NULL CHECK (length(day)=10 AND day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
 file_name TEXT NOT NULL,
 drive_file_id TEXT NOT NULL CHECK (length(drive_file_id) BETWEEN 1 AND 256),
 tables_count INTEGER NOT NULL CHECK (typeof(tables_count)='integer' AND tables_count BETWEEN 1 AND 500),
 rows_total INTEGER NOT NULL CHECK (typeof(rows_total)='integer' AND rows_total BETWEEN 0 AND 9007199254740991),
 bytes_total INTEGER NOT NULL CHECK (typeof(bytes_total)='integer' AND bytes_total BETWEEN 1 AND 9007199254740991),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE INDEX idx_backup_exports_day ON backup_exports(day);

-- M44: which of the FIXED, code-reviewed FX sources are enabled. The list itself lives in code; this table only holds the owner's on/off choice.
-- At least two sources must stay enabled (a primary and an automatic backup), enforced here as well as in code. Rows are never deleted.
CREATE TABLE fx_source_settings (
  code TEXT PRIMARY KEY NOT NULL CHECK(code IN ('open_er_api','fawaz_jsdelivr','fawaz_pages')),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
INSERT INTO fx_source_settings(code,enabled,created_at,created_by,updated_at,updated_by) VALUES
 ('open_er_api',1,'2026-12-01T00:00:00.000Z','system:migration','2026-12-01T00:00:00.000Z','system:migration'),
 ('fawaz_jsdelivr',1,'2026-12-01T00:00:00.000Z','system:migration','2026-12-01T00:00:00.000Z','system:migration'),
 ('fawaz_pages',1,'2026-12-01T00:00:00.000Z','system:migration','2026-12-01T00:00:00.000Z','system:migration');
CREATE TRIGGER fx_source_settings_no_delete BEFORE DELETE ON fx_source_settings
BEGIN SELECT RAISE(ABORT,'fx_source_settings_immutable'); END;
CREATE TRIGGER fx_source_settings_min_two BEFORE UPDATE OF enabled ON fx_source_settings
WHEN NEW.enabled=0 AND (SELECT COUNT(*) FROM fx_source_settings WHERE enabled=1 AND code<>NEW.code)<2
BEGIN SELECT RAISE(ABORT,'fx_sources_minimum'); END;

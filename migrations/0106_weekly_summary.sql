-- Local synthetic-only weekly reporting. No individual subject references or stored rendered text.
CREATE TABLE assistant_weekly_fixtures(
 id TEXT PRIMARY KEY, weekly_start TEXT NOT NULL UNIQUE CHECK(weekly_start IN ('2026-11-02','2026-11-09','2026-11-16','2026-11-08','2026-11-15')),
 weekly_end TEXT NOT NULL CHECK(date(weekly_start,'+7 days') IS weekly_end), weekly_catalog_key TEXT NOT NULL CHECK(weekly_catalog_key='weekly_demo_v1'),
 created_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at), created_by TEXT NOT NULL, updated_at TEXT NOT NULL CHECK(updated_at=created_at), deleted_at TEXT CHECK(deleted_at IS NULL)
);
CREATE TABLE assistant_weekly_release_ledger(
 id TEXT PRIMARY KEY, weekly_start TEXT NOT NULL UNIQUE REFERENCES assistant_weekly_fixtures(weekly_start),
 weekly_floor INTEGER NOT NULL CHECK(typeof(weekly_floor)='integer' AND weekly_floor BETWEEN 20 AND 10000),
 weekly_new INTEGER CHECK(weekly_new IS NULL OR (typeof(weekly_new)='integer' AND weekly_new BETWEEN weekly_floor AND 500000)),
 weekly_qualified INTEGER CHECK(weekly_qualified IS NULL OR (typeof(weekly_qualified)='integer' AND weekly_qualified BETWEEN weekly_floor AND 500000)),
 weekly_booked INTEGER CHECK(weekly_booked IS NULL OR (typeof(weekly_booked)='integer' AND weekly_booked BETWEEN weekly_floor AND 500000)),
 weekly_attended INTEGER CHECK(weekly_attended IS NULL OR (typeof(weekly_attended)='integer' AND weekly_attended BETWEEN weekly_floor AND 500000)),
 weekly_subscribed INTEGER CHECK(weekly_subscribed IS NULL OR (typeof(weekly_subscribed)='integer' AND weekly_subscribed BETWEEN weekly_floor AND 100000)),
 weekly_stopped INTEGER CHECK(weekly_stopped IS NULL OR (typeof(weekly_stopped)='integer' AND weekly_stopped BETWEEN weekly_floor AND 100000)),
 created_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at), created_by TEXT NOT NULL, updated_at TEXT NOT NULL CHECK(updated_at=created_at), deleted_at TEXT CHECK(deleted_at IS NULL),
 CHECK((weekly_new IS NULL AND weekly_qualified IS NULL AND weekly_booked IS NULL AND weekly_attended IS NULL AND weekly_subscribed IS NULL) OR
 (weekly_new IS NOT NULL AND weekly_qualified IS NOT NULL AND weekly_booked IS NOT NULL AND weekly_attended IS NOT NULL AND weekly_subscribed IS NOT NULL
  AND weekly_new-weekly_qualified>=weekly_floor AND weekly_qualified-weekly_booked>=weekly_floor AND weekly_booked-weekly_attended>=weekly_floor AND weekly_attended-weekly_subscribed>=weekly_floor))
);
CREATE TABLE assistant_weekly_summary_history(
 id TEXT PRIMARY KEY, weekly_start TEXT NOT NULL REFERENCES assistant_weekly_release_ledger(weekly_start),
 weekly_revision INTEGER NOT NULL CHECK(typeof(weekly_revision)='integer' AND weekly_revision BETWEEN 1 AND 100),
 weekly_version INTEGER NOT NULL CHECK(typeof(weekly_version)='integer' AND weekly_version BETWEEN 1 AND weekly_revision),
 weekly_language TEXT NOT NULL CHECK(weekly_language IN ('ar','en')), weekly_action TEXT NOT NULL CHECK(weekly_action IN ('proposed','regenerated','approved','rejected')),
 weekly_status TEXT NOT NULL CHECK(weekly_status IN ('pending','approved','rejected')),
 weekly_creator_id TEXT NOT NULL REFERENCES users(id), weekly_actor_id TEXT NOT NULL REFERENCES users(id),
 weekly_actor_role TEXT NOT NULL CHECK(weekly_actor_role IN ('owner','admin')),
 weekly_day TEXT NOT NULL CHECK(date(weekly_day) IS weekly_day),
 weekly_expires_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',weekly_expires_at) IS weekly_expires_at),
 created_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at), created_by TEXT NOT NULL, updated_at TEXT NOT NULL CHECK(updated_at=created_at), deleted_at TEXT CHECK(deleted_at IS NULL),
 UNIQUE(weekly_start,weekly_revision), CHECK(created_by='user:'||weekly_actor_id AND created_at<weekly_expires_at),
 CHECK((weekly_action IN ('proposed','regenerated') AND weekly_status='pending') OR (weekly_action IN ('approved','rejected') AND weekly_action=weekly_status))
);
CREATE INDEX idx_weekly_end ON assistant_weekly_fixtures(weekly_end);
CREATE INDEX idx_weekly_usage ON assistant_weekly_summary_history(weekly_day,weekly_action);
CREATE INDEX idx_weekly_creator ON assistant_weekly_summary_history(weekly_creator_id);
CREATE INDEX idx_weekly_actor ON assistant_weekly_summary_history(weekly_actor_id);
CREATE TRIGGER assistant_weekly_fixtures_no_update BEFORE UPDATE ON assistant_weekly_fixtures BEGIN SELECT RAISE(ABORT,'weekly append-only'); END;
CREATE TRIGGER assistant_weekly_fixtures_no_delete BEFORE DELETE ON assistant_weekly_fixtures BEGIN SELECT RAISE(ABORT,'weekly append-only'); END;
CREATE TRIGGER assistant_weekly_release_ledger_no_update BEFORE UPDATE ON assistant_weekly_release_ledger BEGIN SELECT RAISE(ABORT,'weekly append-only'); END;
CREATE TRIGGER assistant_weekly_release_ledger_no_delete BEFORE DELETE ON assistant_weekly_release_ledger BEGIN SELECT RAISE(ABORT,'weekly append-only'); END;
CREATE TRIGGER assistant_weekly_summary_history_no_update BEFORE UPDATE ON assistant_weekly_summary_history BEGIN SELECT RAISE(ABORT,'weekly append-only'); END;
CREATE TRIGGER assistant_weekly_summary_history_no_delete BEFORE DELETE ON assistant_weekly_summary_history BEGIN SELECT RAISE(ABORT,'weekly append-only'); END;
CREATE TRIGGER weekly_fixture_insert_guard BEFORE INSERT ON assistant_weekly_fixtures BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM assistant_weekly_fixtures WHERE id=NEW.id OR weekly_start=NEW.weekly_start) THEN RAISE(ABORT,'weekly append-only') END;
END;
CREATE TRIGGER weekly_release_insert_guard BEFORE INSERT ON assistant_weekly_release_ledger BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM assistant_weekly_release_ledger WHERE id=NEW.id OR weekly_start=NEW.weekly_start) THEN RAISE(ABORT,'weekly append-only') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM assistant_weekly_release_ledger r JOIN assistant_weekly_fixtures f ON f.weekly_start=r.weekly_start JOIN assistant_weekly_fixtures n ON n.weekly_start=NEW.weekly_start WHERE f.weekly_start<n.weekly_end AND f.weekly_end>n.weekly_start) THEN RAISE(ABORT,'weekly overlapping release') END;
END;
CREATE TRIGGER weekly_history_insert_guard BEFORE INSERT ON assistant_weekly_summary_history BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM assistant_weekly_summary_history WHERE id=NEW.id OR (weekly_start=NEW.weekly_start AND weekly_revision=NEW.weekly_revision)) THEN RAISE(ABORT,'weekly append-only') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.weekly_actor_id AND role=NEW.weekly_actor_role AND active=1 AND deleted_at IS NULL) THEN RAISE(ABORT,'weekly actor') END;
 SELECT CASE WHEN NEW.weekly_action='proposed' AND (NEW.weekly_revision<>1 OR NEW.weekly_version<>1 OR NEW.weekly_creator_id<>NEW.weekly_actor_id OR EXISTS(SELECT 1 FROM assistant_weekly_summary_history WHERE weekly_start=NEW.weekly_start)) THEN RAISE(ABORT,'weekly proposal') END;
 SELECT CASE WHEN NEW.weekly_action<>'proposed' AND NOT EXISTS(
  SELECT 1 FROM assistant_weekly_summary_history p WHERE p.weekly_start=NEW.weekly_start AND p.weekly_revision=NEW.weekly_revision-1
   AND NOT EXISTS(SELECT 1 FROM assistant_weekly_summary_history n WHERE n.weekly_start=p.weekly_start AND n.weekly_revision>p.weekly_revision)
   AND p.weekly_creator_id=NEW.weekly_creator_id AND p.weekly_expires_at=NEW.weekly_expires_at AND p.created_at<=NEW.created_at
   AND ((NEW.weekly_action='regenerated' AND NEW.weekly_version=p.weekly_version+1 AND NEW.weekly_language<>p.weekly_language AND NEW.weekly_revision<100)
    OR (NEW.weekly_action IN ('approved','rejected') AND p.weekly_status='pending' AND NEW.weekly_version=p.weekly_version AND NEW.weekly_language=p.weekly_language))
 ) THEN RAISE(ABORT,'weekly transition') END;
END;

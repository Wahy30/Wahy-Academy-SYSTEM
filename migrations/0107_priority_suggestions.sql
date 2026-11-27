-- Synthetic-only priority journal. No family reference, free text, actual priority or event.
CREATE TABLE assistant_priority_history(
 id TEXT PRIMARY KEY, priority_fixture_key TEXT NOT NULL CHECK(priority_fixture_key IN ('demo_hot','demo_warm','demo_cold','demo_optout','demo_refused','demo_conflict','demo_empty','demo_declined')),
 priority_revision INTEGER NOT NULL CHECK(typeof(priority_revision)='integer' AND priority_revision BETWEEN 1 AND 100),
 priority_version INTEGER NOT NULL CHECK(typeof(priority_version)='integer' AND priority_version BETWEEN 1 AND priority_revision),
 priority_engine_key TEXT NOT NULL CHECK(priority_engine_key='priority_offline_v1'),
 priority_policy_json TEXT NOT NULL CHECK(length(priority_policy_json) BETWEEN 2 AND 1024 AND json_valid(priority_policy_json) AND json_type(priority_policy_json)='object'),
 priority_outcome TEXT NOT NULL CHECK(priority_outcome IN ('suggested','manual_review','blocked')),
 priority_reason_key TEXT NOT NULL CHECK(priority_reason_key IN ('scored','conflicting_signals','insufficient_signals','contact_blocked')),
 priority_score INTEGER, priority_value TEXT,
 priority_action TEXT NOT NULL CHECK(priority_action IN ('proposed','regenerated','approved','rejected','reviewed')),
 priority_status TEXT NOT NULL CHECK(priority_status IN ('pending','blocked','approved','rejected','reviewed')),
 priority_creator_id TEXT NOT NULL REFERENCES users(id), priority_actor_id TEXT NOT NULL REFERENCES users(id),
 priority_actor_role TEXT NOT NULL CHECK(priority_actor_role IN ('owner','admin')),
 priority_day TEXT NOT NULL CHECK(date(priority_day) IS priority_day),
 priority_valid_until TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',priority_valid_until) IS priority_valid_until),
 priority_retain_until TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',priority_retain_until) IS priority_retain_until),
 created_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at),
 created_by TEXT NOT NULL CHECK(created_by='user:'||priority_actor_id), updated_at TEXT NOT NULL CHECK(updated_at=created_at), deleted_at TEXT CHECK(deleted_at IS NULL),
 UNIQUE(priority_fixture_key,priority_revision),
 CHECK(created_at<priority_valid_until AND priority_valid_until<=priority_retain_until),
 CHECK((priority_outcome='suggested' AND priority_reason_key='scored' AND priority_score IS NOT NULL AND typeof(priority_score)='integer' AND priority_score BETWEEN 0 AND 100 AND priority_value IS NOT NULL AND priority_value IN ('hot','warm','cold')) OR
 (priority_outcome='manual_review' AND priority_reason_key IN ('conflicting_signals','insufficient_signals') AND priority_score IS NULL AND priority_value IS NULL) OR
 (priority_outcome='blocked' AND priority_reason_key='contact_blocked' AND priority_score IS NULL AND priority_value IS NULL)),
 CHECK((priority_fixture_key IN ('demo_optout','demo_refused') AND priority_outcome='blocked') OR (priority_fixture_key NOT IN ('demo_optout','demo_refused') AND priority_outcome<>'blocked')),
 CHECK((priority_fixture_key IN ('demo_conflict','demo_empty') AND priority_outcome='manual_review') OR (priority_fixture_key NOT IN ('demo_conflict','demo_empty') AND priority_outcome<>'manual_review')),
 CHECK((priority_action IN ('proposed','regenerated') AND ((priority_outcome='blocked' AND priority_status='blocked') OR (priority_outcome<>'blocked' AND priority_status='pending'))) OR
 (priority_action='approved' AND priority_status='approved' AND priority_outcome='suggested') OR
 (priority_action='reviewed' AND priority_status='reviewed' AND priority_outcome='manual_review') OR
 (priority_action='rejected' AND priority_status='rejected' AND priority_outcome<>'blocked'))
);
CREATE INDEX idx_priority_usage ON assistant_priority_history(priority_day,priority_action);
CREATE INDEX idx_priority_creator ON assistant_priority_history(priority_creator_id);
CREATE INDEX idx_priority_actor ON assistant_priority_history(priority_actor_id);
CREATE TRIGGER priority_history_no_update BEFORE UPDATE ON assistant_priority_history BEGIN SELECT RAISE(ABORT,'priority append-only'); END;
CREATE TRIGGER priority_history_no_delete BEFORE DELETE ON assistant_priority_history BEGIN SELECT RAISE(ABORT,'priority append-only'); END;
CREATE TRIGGER priority_history_insert_guard BEFORE INSERT ON assistant_priority_history BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM assistant_priority_history WHERE id=NEW.id OR (priority_fixture_key=NEW.priority_fixture_key AND priority_revision=NEW.priority_revision)) THEN RAISE(ABORT,'priority append-only') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.priority_actor_id AND role=NEW.priority_actor_role AND active=1 AND deleted_at IS NULL) THEN RAISE(ABORT,'priority actor') END;
 SELECT CASE WHEN NEW.priority_action='proposed' AND (NEW.priority_revision<>1 OR NEW.priority_version<>1 OR NEW.priority_creator_id<>NEW.priority_actor_id OR EXISTS(SELECT 1 FROM assistant_priority_history WHERE priority_fixture_key=NEW.priority_fixture_key)) THEN RAISE(ABORT,'priority proposal') END;
 SELECT CASE WHEN NEW.priority_action<>'proposed' AND NOT EXISTS(
  SELECT 1 FROM assistant_priority_history p WHERE p.priority_fixture_key=NEW.priority_fixture_key AND p.priority_revision=NEW.priority_revision-1
   AND NOT EXISTS(SELECT 1 FROM assistant_priority_history n WHERE n.priority_fixture_key=p.priority_fixture_key AND n.priority_revision>p.priority_revision)
   AND p.priority_creator_id=NEW.priority_creator_id AND p.priority_retain_until=NEW.priority_retain_until AND p.priority_engine_key=NEW.priority_engine_key AND p.created_at<=NEW.created_at
   AND ((NEW.priority_action='regenerated' AND p.priority_outcome<>'blocked' AND NEW.priority_outcome=p.priority_outcome AND NEW.priority_reason_key=p.priority_reason_key AND NEW.priority_version=p.priority_version+1 AND NEW.priority_revision<100 AND (NEW.priority_policy_json<>p.priority_policy_json OR NEW.created_at>=p.priority_valid_until))
    OR (NEW.priority_action IN ('approved','rejected','reviewed') AND p.priority_status='pending' AND NEW.priority_version=p.priority_version AND NEW.priority_policy_json=p.priority_policy_json AND NEW.priority_outcome=p.priority_outcome AND NEW.priority_reason_key=p.priority_reason_key AND NEW.priority_score IS p.priority_score AND NEW.priority_value IS p.priority_value AND NEW.priority_valid_until=p.priority_valid_until))
 ) THEN RAISE(ABORT,'priority transition') END;
END;

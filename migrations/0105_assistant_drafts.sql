-- Synthetic-only assistant journal. No subject references, rendered text or send path.
CREATE TABLE assistant_draft_history(
 id TEXT PRIMARY KEY, assistant_draft_id TEXT NOT NULL CHECK(length(assistant_draft_id)=36 AND substr(assistant_draft_id,9,1)='-' AND substr(assistant_draft_id,14,1)='-' AND substr(assistant_draft_id,19,1)='-' AND substr(assistant_draft_id,24,1)='-' AND substr(assistant_draft_id,15,1)='4' AND substr(assistant_draft_id,20,1) IN ('8','9','a','b') AND length(replace(assistant_draft_id,'-',''))=32 AND replace(assistant_draft_id,'-','') NOT GLOB '*[^0-9a-f]*'),
 assistant_revision INTEGER NOT NULL CHECK(typeof(assistant_revision)='integer' AND assistant_revision BETWEEN 1 AND 200),
 assistant_version INTEGER NOT NULL CHECK(typeof(assistant_version)='integer' AND assistant_version BETWEEN 1 AND assistant_revision),
 assistant_action TEXT NOT NULL CHECK(assistant_action IN ('proposed','edited','approved','rejected')),
 assistant_status TEXT NOT NULL CHECK(assistant_status IN ('pending','approved','rejected')),
 assistant_engine_key TEXT NOT NULL CHECK(assistant_engine_key='offline_v1'),
 assistant_signal_key TEXT NOT NULL CHECK(assistant_signal_key IN ('followup_no_reply','trial_followup','reschedule_request')),
 assistant_language_key TEXT NOT NULL CHECK(assistant_language_key IN ('ar','en')),
 assistant_style_key TEXT NOT NULL CHECK(assistant_style_key IN ('standard','short')),
 assistant_creator_id TEXT NOT NULL REFERENCES users(id), assistant_actor_id TEXT NOT NULL REFERENCES users(id),
 assistant_actor_role TEXT NOT NULL CHECK(assistant_actor_role IN ('owner','admin','sales','coordinator')),
 assistant_day TEXT NOT NULL CHECK(date(assistant_day) IS assistant_day),
 assistant_expires_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',assistant_expires_at) IS assistant_expires_at),
 created_at TEXT NOT NULL CHECK(strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at),
 created_by TEXT NOT NULL CHECK(created_by='user:'||assistant_actor_id),
 updated_at TEXT NOT NULL CHECK(updated_at=created_at), deleted_at TEXT CHECK(deleted_at IS NULL),
 UNIQUE(assistant_draft_id,assistant_revision),
 CHECK(created_at<assistant_expires_at),
 CHECK((assistant_action IN ('proposed','edited') AND assistant_status='pending') OR (assistant_action IN ('approved','rejected') AND assistant_status=assistant_action))
);
CREATE INDEX idx_assistant_day_action ON assistant_draft_history(assistant_day,assistant_action);
CREATE INDEX idx_assistant_creator ON assistant_draft_history(assistant_creator_id);
CREATE INDEX idx_assistant_actor ON assistant_draft_history(assistant_actor_id);
CREATE TRIGGER assistant_history_no_update BEFORE UPDATE ON assistant_draft_history BEGIN SELECT RAISE(ABORT,'assistant append-only'); END;
CREATE TRIGGER assistant_history_no_delete BEFORE DELETE ON assistant_draft_history BEGIN SELECT RAISE(ABORT,'assistant append-only'); END;
CREATE TRIGGER assistant_history_insert_guard BEFORE INSERT ON assistant_draft_history BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM assistant_draft_history WHERE id=NEW.id OR (assistant_draft_id=NEW.assistant_draft_id AND assistant_revision=NEW.assistant_revision)) THEN RAISE(ABORT,'assistant append-only') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.assistant_actor_id AND role=NEW.assistant_actor_role AND active=1 AND deleted_at IS NULL) THEN RAISE(ABORT,'assistant actor') END;
 SELECT CASE WHEN NEW.assistant_action='proposed' AND (NEW.assistant_revision<>1 OR NEW.assistant_version<>1 OR NEW.assistant_creator_id<>NEW.assistant_actor_id OR EXISTS(SELECT 1 FROM assistant_draft_history WHERE assistant_draft_id=NEW.assistant_draft_id)) THEN RAISE(ABORT,'assistant proposal') END;
 SELECT CASE WHEN NEW.assistant_action<>'proposed' AND NOT EXISTS(
  SELECT 1 FROM assistant_draft_history p WHERE p.assistant_draft_id=NEW.assistant_draft_id AND p.assistant_revision=NEW.assistant_revision-1
   AND NOT EXISTS(SELECT 1 FROM assistant_draft_history n WHERE n.assistant_draft_id=p.assistant_draft_id AND n.assistant_revision>p.assistant_revision)
   AND p.assistant_creator_id=NEW.assistant_creator_id AND p.assistant_expires_at=NEW.assistant_expires_at AND p.assistant_engine_key=NEW.assistant_engine_key AND p.created_at<=NEW.created_at
   AND ((NEW.assistant_action='edited' AND NEW.assistant_version=p.assistant_version+1 AND (NEW.assistant_actor_id=p.assistant_creator_id OR NEW.assistant_actor_role IN ('owner','admin')) AND (NEW.assistant_signal_key<>p.assistant_signal_key OR NEW.assistant_language_key<>p.assistant_language_key OR NEW.assistant_style_key<>p.assistant_style_key))
    OR (NEW.assistant_action IN ('approved','rejected') AND NEW.assistant_actor_role IN ('owner','admin') AND p.assistant_status='pending' AND NEW.assistant_version=p.assistant_version AND NEW.assistant_signal_key=p.assistant_signal_key AND NEW.assistant_language_key=p.assistant_language_key AND NEW.assistant_style_key=p.assistant_style_key))
 ) THEN RAISE(ABORT,'assistant transition') END;
END;

-- Task 7b: keep the existing lifecycle CHECK; paused has an explicit reservation substate.
-- NULL policy fields are legacy pauses; the bounded subscriptions hook initializes them.
ALTER TABLE subscriptions ADD COLUMN pause_id TEXT;
ALTER TABLE subscriptions ADD COLUMN pause_hold_until TEXT CHECK (pause_hold_until IS NULL OR date(pause_hold_until) IS pause_hold_until);
ALTER TABLE subscriptions ADD COLUMN pause_warning_on TEXT CHECK (pause_warning_on IS NULL OR (date(pause_warning_on) IS pause_warning_on AND pause_hold_until IS NOT NULL AND pause_warning_on < pause_hold_until));
ALTER TABLE subscriptions ADD COLUMN pause_warned_at TEXT;
ALTER TABLE subscriptions ADD COLUMN pause_released_on TEXT CHECK (pause_released_on IS NULL OR (pause_hold_until IS NOT NULL AND pause_released_on = pause_hold_until));
CREATE UNIQUE INDEX uq_subscriptions_pause_id ON subscriptions (pause_id) WHERE pause_id IS NOT NULL;
CREATE INDEX idx_subscriptions_pause_expiry ON subscriptions (pause_hold_until, id) WHERE status = 'paused' AND pause_released_on IS NULL AND deleted_at IS NULL;
CREATE INDEX idx_subscriptions_pause_warning ON subscriptions (pause_warning_on, id) WHERE status = 'paused' AND pause_released_on IS NULL AND pause_warned_at IS NULL AND deleted_at IS NULL;

// Family-level lifecycle predicates only; no billing, price, teacher, or child fields.
const SCOPE="s.family_id IN (SELECT id FROM lineage WHERE root=f.id) AND s.deleted_at IS NULL AND s.start_date<=?5";
const CURRENT=SCOPE+" AND (s.end_date IS NULL OR s.end_date>?5)";
export const AUDIENCE_EVER_SQL="EXISTS(SELECT 1 FROM subscriptions s WHERE "+SCOPE+")";
export const AUDIENCE_ACTIVE_SQL="EXISTS(SELECT 1 FROM subscriptions s WHERE "+CURRENT+" AND s.status='active')";
export const AUDIENCE_CURRENT_SQL="EXISTS(SELECT 1 FROM subscriptions s WHERE "+CURRENT+" AND s.status IN ('active','paused'))";
export const AUDIENCE_PAUSE_SQL="(SELECT MIN(s.paused_at) FROM subscriptions s WHERE "+CURRENT+" AND s.status='paused' AND s.paused_at IS NOT NULL AND s.paused_at<=?6)";
export const AUDIENCE_FORMER_SQL="EXISTS(SELECT 1 FROM subscriptions s WHERE "+SCOPE+" AND s.status='stopped' AND s.end_date<=?5 AND s.stop_reason_key NOT IN ('changed','erased')) AND NOT "+AUDIENCE_CURRENT_SQL;

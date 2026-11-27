// Family-level predicate only; no child identity or trial report content.
export const AUDIENCE_TRIAL_LAST_SQL="(SELECT MAX(t.starts_at) FROM trials t WHERE t.family_id IN (SELECT id FROM lineage WHERE root=f.id) AND t.deleted_at IS NULL AND t.status='attended' AND t.starts_at<=?6)";

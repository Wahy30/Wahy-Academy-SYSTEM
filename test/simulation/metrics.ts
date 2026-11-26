export async function collectMetrics(db: D1Database) {
  const counts = await db.prepare(`SELECT
    (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND active=1) AS users,
    (SELECT COUNT(*) FROM families WHERE deleted_at IS NULL) AS families,
    (SELECT COUNT(*) FROM children WHERE deleted_at IS NULL) AS children,
    (SELECT COUNT(*) FROM teachers WHERE deleted_at IS NULL AND active=1) AS teachers,
    (SELECT COUNT(*) FROM teacher_availability WHERE deleted_at IS NULL) AS availability,
    (SELECT COUNT(*) FROM family_contacts WHERE deleted_at IS NULL) AS contacts,
    (SELECT COUNT(*) FROM trials WHERE deleted_at IS NULL AND status='booked') AS booked_trials,
    (SELECT COUNT(*) FROM subscriptions WHERE deleted_at IS NULL AND status='active') AS active_subscriptions,
    (SELECT COUNT(*) FROM tasks WHERE status='open') AS open_tasks,
    (SELECT COUNT(*) FROM events WHERE status='done') AS done_events,
    (SELECT COUNT(*) FROM events WHERE status<>'done') AS unfinished_events`).first<Record<string, number>>();
  if (!counts) throw new Error('metrics query returned no row');
  const roles = (await db.prepare('SELECT role, COUNT(*) AS n FROM users WHERE active=1 AND deleted_at IS NULL GROUP BY role ORDER BY role').all<{ role: string; n: number }>()).results;
  const timezones = (await db.prepare('SELECT timezone, COUNT(*) AS n FROM families WHERE deleted_at IS NULL GROUP BY timezone ORDER BY timezone').all<{ timezone: string; n: number }>()).results;
  return { counts, roles, timezones };
}
export type Metrics = Awaited<ReturnType<typeof collectMetrics>>;

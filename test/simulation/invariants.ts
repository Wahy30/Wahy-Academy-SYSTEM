import type { Metrics } from './metrics';
import type { SmokeResult } from './scenarios';
import { INITIAL_CLOCK } from './clock';

export type Finding = { id: string; check: string; evidence: unknown };

export async function checkInvariants(db: D1Database, m: Metrics, smoke: SmokeResult, bookingClock: string) {
  const findings: Finding[] = [];
  const check = (ok: boolean, id: string, label: string, evidence: unknown) => { if (!ok) findings.push({ id, check: label, evidence }); };
  const c = m.counts, roles = Object.fromEntries(m.roles.map(r => [r.role, r.n])), zones = Object.fromEntries(m.timezones.map(r => [r.timezone, r.n]));
  check(c.users === 29 && c.families === 100 && c.children === 150 && c.teachers === 20 && c.availability === 100 && c.contacts === 100 &&
    roles.owner === 1 && roles.admin === 1 && roles.marketing === 1 && roles.sales === 4 && roles.coordinator === 2 && roles.teacher === 20 &&
    zones['America/New_York'] === 70 && zones['Africa/Cairo'] === 30,
  'SIM-F-001', 'academy census and cohort distribution', { counts: c, roles, zones });
  const integrity = await db.prepare(`SELECT
    (SELECT COUNT(*) FROM children c LEFT JOIN families f ON f.id=c.family_id WHERE f.id IS NULL OR f.deleted_at IS NOT NULL) AS orphan_children,
    (SELECT COUNT(*) FROM teachers t LEFT JOIN users u ON u.id=t.user_id WHERE u.id IS NULL OR u.role<>'teacher' OR u.active<>1) AS unlinked_teachers,
    (SELECT COUNT(*) FROM families f LEFT JOIN users u ON u.id=f.assignee_id WHERE u.id IS NULL OR u.role<>'sales' OR u.active<>1 OR f.next_step_at IS NULL OR f.source_key IS NULL) AS invalid_families,
    (SELECT COUNT(*) FROM families WHERE created_at<>?1) AS wrong_seed_clock,
    (SELECT COUNT(*)-COUNT(DISTINCT phone_e164) FROM family_contacts) AS duplicate_phones`).bind(INITIAL_CLOCK).first<Record<string, number>>();
  check(integrity !== null && Object.values(integrity).every(n => n === 0), 'SIM-F-002', 'seed integrity and fixed clock', integrity);
  const trial = await db.prepare('SELECT status, starts_at, created_at FROM trials WHERE id=?').bind(smoke.trialId).first<{ status: string; starts_at: string; created_at: string }>();
  const family = await db.prepare('SELECT stage_key FROM families WHERE id=?').bind(smoke.familyId).first<{ stage_key: string }>();
  const history = await db.prepare("SELECT COUNT(*) AS n FROM stage_history WHERE family_id=? AND to_stage_key='trial_booked'").bind(smoke.familyId).first<{ n: number }>();
  check(smoke.overlapStatus === 409 && smoke.overlapCode === 'conflict' && c.booked_trials === 1 && trial?.status === 'booked' && trial.starts_at === smoke.starts_at &&
    trial.created_at === bookingClock && family?.stage_key === 'trial_booked' && history?.n === 1 && c.unfinished_events === 0,
  'SIM-F-003', 'trial booking, overlapping rejection and outbox/pipeline consistency', { smoke, trial, family, history, booked: c.booked_trials, unfinishedEvents: c.unfinished_events, bookingClock });
  return findings;
}

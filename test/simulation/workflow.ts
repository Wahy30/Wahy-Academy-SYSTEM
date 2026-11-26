import type { Academy, SimulationApi } from './seed';
import { seedPlan } from './seed';
import type { startClock } from './clock';
import type { Finding } from './invariants';

type Clock = ReturnType<typeof startClock>;
type Trial = { id: string; updated_at: string; status: string };
type Sub = { id: string; updated_at: string; status: string };
type Row = { index: number; familyId: string; childId: string; salesId: string; teacherId: string; teacherUserId: string; coordinatorId: string; slot: number; trial?: Trial; subscription?: Sub; blocked?: boolean };
export type WorkflowResult = { rows: Row[]; findings: Finding[]; edgeMetrics: Record<string, number | string> };
async function request<T>(api: SimulationApi, actor: string, path: string, status: number, body?: unknown): Promise<T> {
  const r = await api<T>(body === undefined ? 'GET' : 'POST', path, actor, body);
  if (r.status !== status) throw new Error(JSON.stringify({ path, expected: status, actual: r.status, body: r.body }));
  return r.body;
}
async function move(api: SimulationApi, r: Row, stage: string) {
  const path = `/pipeline/families/${r.familyId}`;
  const h = await request<{ current: { last_history_id: string | null } }>(api, r.salesId, path + '/history', 200);
  const result = await request<{ stage_key: string }>(api, r.salesId, path + '/move', 200, { to_stage_key: stage, expected_last_history_id: h.current.last_history_id });
  if (result.stage_key !== stage) throw new Error(`move returned ${result.stage_key}, expected ${stage}`);
}
async function seedPrice(db: D1Database, clock: Clock) {
  const pkg = await db.prepare("SELECT id FROM packages WHERE key='m30_w2' AND active=1 AND deleted_at IS NULL").first<{ id: string }>();
  if (!pkg) throw new Error('expected active m30_w2 migration package');
  // No price-write API. One fixed fictional amount from existing staging seed, no new price calculation.
  const at = clock.now().toISOString();
  await db.prepare("INSERT INTO price_list (id,package_id,currency,amount,effective_from,created_at,created_by,updated_at) VALUES ('sim_f2_price',?,'USD',4000,'2026-01-01',?,'seed:simulation',?)").bind(pkg.id, at, at).run();
  return pkg.id;
}
const count = async (db: D1Database, sql: string, ...args: unknown[]) => (await db.prepare(sql).bind(...args).first<{ n: number }>())!.n;
export async function normalWorkflow(api: SimulationApi, academy: Academy, db: D1Database, clock: Clock): Promise<WorkflowResult> {
  const findings: Finding[] = [], edgeMetrics: WorkflowResult['edgeMetrics'] = {}, plan = seedPlan(), teacherUsers = academy.staff.filter(s => s.role === 'teacher'), coordinators = academy.staff.filter(s => s.role === 'coordinator');
  const rows: Row[] = academy.families.map((f, i) => ({
    index: i + 1, familyId: f.id, childId: f.children[0]!.id, salesId: f.salesId, teacherId: academy.teachers[i % 20]!.id,
    teacherUserId: teacherUsers[i % 20]!.id, coordinatorId: coordinators[i % 2]!.id, slot: Math.floor(i / 20),
  }));
  async function phase(id: string, name: string, action: (r: Row) => Promise<void>, selected = rows) {
    for (const r of selected) {
      if (r.blocked) continue;
      try { await action(r); }
      catch (error) { r.blocked = true; findings.push({ id, check: name, evidence: { family: r.index, familyId: r.familyId, error: error instanceof Error ? error.message : String(error) } }); }
    }
  }
  async function edge(id: string, name: string, action: () => Promise<void>) {
    try { await action(); } catch (error) { findings.push({ id, check: name, evidence: error instanceof Error ? error.message : String(error) }); }
  }
  const start = (r: Row) => new Date(Date.parse('2026-01-18T12:00:00.000Z') + r.slot * 3_600_000).toISOString();
  const bookBody = (r: Row, starts_at = start(r)) => ({ child_id: r.childId, teacher_id: r.teacherId, starts_at, duration_min: 30 });
  clock.advance(60 * 60_000);
  await phase('SIM-F-005', 'qualify lead', async r => {
    const spec = plan.families[r.index - 1]!, child = spec.children[0]!;
    const answers = { child_age: String(2026 - child.birth_year), child_level: child.level_key, goal: child.goal_key, timezone: spec.timezone,
      preferred_times: 'SIM 14:00–19:00 Cairo', email: `family-${r.index}@example.test`, service_interest: 'SIM interested' };
    for (const [question_key, answer] of Object.entries(answers)) await request(api, r.salesId, `/families/${r.familyId}/qualification`, 200, { question_key, answer });
    await move(api, r, 'qualified');
  });
  clock.advance(60_000);
  const first = rows[0]!, rescheduled = rows[20]!, noShow = rows[1]!, stopped = rows[2]!;
  await edge('SIM-F-015', 'unavailable teacher request rejected', async () => {
    const r = await api<{ error?: { code: string } }>('POST', '/trials', first.salesId, bookBody(first, '2026-01-18T06:00:00.000Z'));
    const n = await count(db, 'SELECT COUNT(*) AS n FROM trials WHERE family_id=?', first.familyId);
    edgeMetrics.unavailable_status = r.status; edgeMetrics.unavailable_rows = n;
    if (r.status !== 409 || r.body.error?.code !== 'conflict' || n !== 0) throw new Error(JSON.stringify({ response: r, rows: n }));
  });
  await phase('SIM-F-006', 'book trial', async r => { r.trial = (await request<{ trial: Trial }>(api, r.salesId, '/trials', 201, bookBody(r))).trial; });
  await edge('SIM-F-016', 'duplicate exact booking rejected without duplicate row', async () => {
    const r = await api<{ error?: { code: string } }>('POST', '/trials', first.salesId, bookBody(first));
    const n = await count(db, 'SELECT COUNT(*) AS n FROM trials WHERE family_id=?', first.familyId);
    edgeMetrics.duplicate_booking_status = r.status; edgeMetrics.duplicate_booking_rows = n;
    if (r.status !== 409 || r.body.error?.code !== 'conflict' || n !== 1) throw new Error(JSON.stringify({ response: r, rows: n }));
  });
  clock.advance(60_000);
  await phase('SIM-F-017', 'reschedule, reject conflict and duplicate retry', async r => {
    const t = r.trial!, path = `/trials/${t.id}/rebook`;
    const rejected = await api<{ error?: { code: string } }>('POST', path, r.salesId, { expected_updated_at: t.updated_at, starts_at: start(first) });
    const unchanged = await db.prepare('SELECT status,updated_at FROM trials WHERE id=?').bind(t.id).first<{status:string;updated_at:string}>();
    edgeMetrics.reschedule_conflict_status = rejected.status;
    if (rejected.status !== 409 || rejected.body.error?.code !== 'conflict' || unchanged?.status !== 'booked' || unchanged.updated_at !== t.updated_at) throw new Error(JSON.stringify({ rejected, unchanged }));
    const input = { expected_updated_at: t.updated_at, starts_at: '2026-01-18T18:00:00.000Z' };
    r.trial = (await request<{ trial: Trial }>(api, r.salesId, path, 201, input)).trial;
    const retry = await api<{error?:{code:string}}>('POST', path, r.salesId, input);
    const old = await db.prepare('SELECT status FROM trials WHERE id=?').bind(t.id).first<{status:string}>();
    const n = await count(db, 'SELECT COUNT(*) AS n FROM trials WHERE rescheduled_from_id=?', t.id);
    edgeMetrics.reschedule_retry_status = retry.status; edgeMetrics.reschedule_replacements = n;
    if (retry.status !== 409 || retry.body.error?.code !== 'conflict' || old?.status !== 'rescheduled' || n !== 1) throw new Error(JSON.stringify({ retry, old, replacements:n }));
  }, [rescheduled]);
  clock.advance(60_000);
  await phase('SIM-F-007', 'record fictional group joined', async r => {
    const t = r.trial!;
    r.trial = (await request<{ trial: Trial }>(api, r.salesId, `/trials/${t.id}/group`, 200, { expected_updated_at: t.updated_at, group_joined: true })).trial;
  });
  clock.advance(Date.parse('2026-01-18T20:00:00.000Z') - clock.now().getTime());
  await phase('SIM-F-008', 'record trial outcome', async r => {
    const t = r.trial!;
    r.trial = (await request<{ trial: Trial }>(api, r.salesId, `/trials/${t.id}/attendance`, 200, { expected_updated_at: t.updated_at, status: r === noShow ? 'no_show' : 'attended' })).trial;
  });
  await edge('SIM-F-018', 'no-show produces one open rebooking task, not offer', async () => {
    if (!noShow.trial) throw new Error('no-show trial missing');
    const tasks = (await db.prepare('SELECT type_key,status FROM tasks WHERE family_id=? AND status=\'open\' ORDER BY type_key').bind(noShow.familyId).all<{type_key:string;status:string}>()).results;
    edgeMetrics.no_show_open_rebook = tasks.filter(t => t.type_key === 'rebook_trial').length;
    if (noShow.trial.status !== 'no_show' || tasks.length !== 1 || tasks[0]?.type_key !== 'rebook_trial') throw new Error(JSON.stringify({ trial:noShow.trial,tasks }));
  });
  clock.advance(60_000);
  const attendees = rows.filter(r => r !== noShow);
  await phase('SIM-F-009', 'teacher report and recorded proposal', async r => {
    let t = r.trial!;
    t = (await request<{ trial: Trial }>(api, r.teacherUserId, `/trials/${t.id}/report`, 200, { expected_updated_at: t.updated_at, level_key: 'beginner', plan: 'SIM fictional teaching plan', lessons_per_week: 2 })).trial;
    r.trial = (await request<{ trial: Trial }>(api, r.salesId, `/trials/${t.id}/offer`, 200, { expected_updated_at: t.updated_at })).trial;
    await move(api, r, 'offer_sent');
  }, attendees);
  clock.advance(60_000);
  const packageId = await seedPrice(db, clock);
  const enrollmentBody = (r:Row) => { const start_local = `${14 + r.slot}:00`; return { child_id: r.childId, teacher_id: r.teacherId, package_id: packageId, currency: 'USD', start_date: '2026-01-19', tz: 'Africa/Cairo', schedules: [{ weekday: 1, start_local }, { weekday: 2, start_local }] }; };
  await phase('SIM-F-010', 'create enrollment', async r => { r.subscription = (await request<{ subscription: Sub }>(api, r.coordinatorId, '/subscriptions', 201, enrollmentBody(r))).subscription; }, attendees);
  await edge('SIM-F-019', 'duplicate enrollment rejected without duplicate subscription', async () => {
    const r = await api<{error?:{code:string}}>('POST', '/subscriptions', first.coordinatorId, enrollmentBody(first));
    const n = await count(db, 'SELECT COUNT(*) AS n FROM subscriptions WHERE child_id=?', first.childId);
    edgeMetrics.duplicate_enrollment_status = r.status; edgeMetrics.duplicate_enrollment_rows = n;
    if (r.status !== 409 || r.body.error?.code !== 'conflict' || n !== 1) throw new Error(JSON.stringify({ response:r,rows:n }));
  });
  clock.advance(60_000);
  await phase('SIM-F-020', 'family requests subscription stop; future lessons removed and retry rejected', async r => {
    const s = r.subscription!, path = `/subscriptions/${s.id}/stop`, input = { expected_updated_at: s.updated_at, stop_reason_key: 'schedule_not_suitable' };
    const before = await count(db, "SELECT COUNT(*) AS n FROM lessons WHERE subscription_id=? AND deleted_at IS NULL AND status='scheduled'", s.id);
    r.subscription = (await request<{subscription:Sub}>(api,r.coordinatorId,path,200,input)).subscription;
    const retry = await api<{error?:{code:string}}>('POST',path,r.coordinatorId,input);
    const after = await count(db, "SELECT COUNT(*) AS n FROM lessons WHERE subscription_id=? AND deleted_at IS NULL AND status='scheduled'", s.id);
    const events = await count(db, "SELECT COUNT(*) AS n FROM events WHERE name='subscription.stopped' AND json_extract(payload_json,'$.subscriptionId')=? AND status='done'",s.id);
    edgeMetrics.stop_lessons_before=before; edgeMetrics.stop_lessons_after=after; edgeMetrics.stop_retry_status=retry.status; edgeMetrics.stop_events=events;
    if (before <= 0 || after !== 0 || r.subscription.status !== 'stopped' || retry.status !== 409 || retry.body.error?.code !== 'conflict' || events !== 1) throw new Error(JSON.stringify({before,after,subscription:r.subscription,retry,events}));
  }, [stopped]);
  return { rows, findings, edgeMetrics };
}

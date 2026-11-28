// Task 7b: regression tests using the existing fake-data harness and local D1 only.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf, zonedToUtc } from '../src/shared/time';
import { hoursReport, usedWeeklyMinutes } from '../src/modules/subscriptions/queries';
import { runDaily, runEvery5m } from '../src/worker/cron';
import { runOutbox } from '../src/worker/outbox';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';

const TODAY = localDate(new Date(), CAIRO_TZ), D1 = addDays(TODAY, 1);
const dateAt = (days: number) => zonedToUtc(addDays(TODAY, days), '12:00', CAIRO_TZ);
const settings = ['subscriptions.pause_hold_days', 'subscriptions.pause_warning_day'];
const taskCount = (subId: string, status = 'open') => n("SELECT COUNT(*) AS n FROM tasks WHERE subscription_id = ?1 AND type_key = 'pause_hold_warning' AND status = ?2", subId, status);
const row = (id: string) => env.DB.prepare('SELECT * FROM subscriptions WHERE id = ?1').bind(id).first<any>();
const run = async (at: Date) => { await runEvery5m(env, frt, at); await runOutbox(env, frt, at); };
const schedule = (time = '19:00') => [{ weekday: weekdayOf(D1), start_local: time }, { weekday: weekdayOf(addDays(D1, 3)), start_local: time }];
async function setting(key: string, value: number | string) {
  const at = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO settings (id, key, value_json, created_at, updated_at) VALUES (?1, ?1, ?2, ?3, ?3)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, deleted_at = NULL, updated_at = excluded.updated_at`).bind(key, JSON.stringify(value), at).run();
}
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare("DELETE FROM settings WHERE key IN (?1, ?2, 'tasks.fallback_coordinator_id', 'labels.task_types.pause_hold_warning')").bind(...settings).run();
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n')).run();
});
async function teacher(user = 'u_teacher', max = 60, confirmDuplicate = false) {
  const r = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: max, user_id: user, ...(confirmDuplicate ? {confirm_duplicate:true} : {}) });
  expect(r.status).toBe(201); const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) expect((await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' })).status).toBe(201);
  return id;
}
async function family(phone: string, optOut = false) {
  const c = await createCard(phone, { timezone: CAIRO_TZ });
  if (optOut) expect((await req('POST', `/families/${c.family.id}/opt-out`, 'admin', { opt_out: true, expected_updated_at: c.family.updated_at })).status).toBe(200);
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  expect(ch.status).toBe(201);
  return { familyId: c.family.id, childId: ch.json.children[0].id as string };
}
const subscribe = (childId: string, teacherId: string, time = '19:00') => req('POST', '/subscriptions', 'coordinator', { child_id: childId, teacher_id: teacherId, package_id: 'pkg_m30_w2', currency: 'USD', tz: CAIRO_TZ, schedules: schedule(time) });
async function pause(id: string, days: number) {
  const s = await row(id);
  const r = await req('POST', `/subscriptions/${id}/pause`, 'coordinator', { return_date: addDays(TODAY, days), expected_updated_at: s.updated_at });
  expect(r.status).toBe(200); return r.json.subscription;
}
async function setup(phone = '+12125550171', max = 60) {
  const t = await teacher('u_teacher', max), f = await family(phone), r = await subscribe(f.childId, t);
  expect(r.status).toBe(201); return { t, f, s: r.json.subscription };
}
// Simulate elapsed days on a real API-created pause. Only test fixture SQL, no production writes.
async function agePause(id: string) {
  await env.DB.prepare('UPDATE subscriptions SET paused_at = ?2, pause_hold_until = ?3, pause_warning_on = ?4 WHERE id = ?1')
    .bind(id, dateAt(-31).toISOString(), addDays(TODAY, -1), addDays(TODAY, -8)).run();
  await run(new Date());
  expect((await row(id)).pause_released_on).toBe(addDays(TODAY, -1));
}
describe('Task 7b — pause holds', () => {
  it('holds capacity, creates one internal staff task on day 23, releases on day 30, never auto-returns after expiry', async () => {
    const { t, s } = await setup();
    const p = await pause(s.id, 40);
    expect(p).toMatchObject({ status: 'paused', pause_reservation_state: 'held', pause_hold_until: addDays(TODAY, 30), pause_warning_on: addDays(TODAY, 23) });
    expect(await usedWeeklyMinutes(env.DB, t)).toBe(60);
    await run(dateAt(22)); expect(await taskCount(s.id)).toBe(0);
    await run(dateAt(23)); await run(dateAt(23)); expect(await taskCount(s.id)).toBe(1);
    const task = await env.DB.prepare("SELECT scope, assignee_id, due_at, title, template_id FROM tasks WHERE subscription_id = ?1 AND type_key = 'pause_hold_warning'").bind(s.id).first();
    expect(task).toEqual({ scope: 'family', assignee_id: 'u_sales', due_at: zonedToUtc(addDays(TODAY, 23), '00:00', CAIRO_TZ).toISOString(), title: 'مراجعة عودة الأسرة قبل انتهاء حجز المواعيد', template_id: null });
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'subscription.pauseHold' AND json_extract(payload_json, '$.phase') = 'warning'")).toBe(1);
    await run(dateAt(30)); await run(dateAt(30));
    expect(await row(s.id)).toMatchObject({ status: 'paused', pause_released_on: addDays(TODAY, 30) });
    expect(await usedWeeklyMinutes(env.DB, t)).toBe(0);
    expect(await taskCount(s.id, 'cancelled')).toBe(1);
    await runDaily(env, frt, dateAt(40)); expect((await row(s.id)).status).toBe('paused');
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'subscription.pauseHold' AND json_extract(payload_json, '$.phase') = 'ended'")).toBe(1);
  });
  it.each([['u_coordinator', 'u_coordinator'], [null, 'role:coordinator']] as const)('assigns day-23 warning to the coordinator fallback when the family assignee is inactive (configured: %s)', async (fallback, expectedAssignee) => {
    const { s } = await setup('+12125550183'); await pause(s.id, 40);
    // Test fixture only: the family still owns its original assignee, but that staff account is inactive.
    await env.DB.prepare("UPDATE users SET active = 0 WHERE id = 'u_sales'").run();
    if (fallback !== null) await setting('tasks.fallback_coordinator_id', fallback);
    await run(dateAt(23)); await run(dateAt(23)); expect(await taskCount(s.id)).toBe(1);
    const warning = await env.DB.prepare("SELECT assignee_id FROM tasks WHERE subscription_id = ?1 AND type_key = 'pause_hold_warning' AND status = 'open'").bind(s.id).first();
    expect(warning).toEqual({ assignee_id: expectedAssignee });
  });
  it('snapshots configured hold/warning dates; return on expiry is not automatic', async () => {
    await setting(settings[0]!, 5); await setting(settings[1]!, 3);
    const { s } = await setup('+12125550172');
    const p = await pause(s.id, 5);
    expect(p).toMatchObject({ pause_hold_until: addDays(TODAY, 5), pause_warning_on: addDays(TODAY, 3) });
    await setting(settings[0]!, 30); await setting(settings[1]!, 23);
    await run(dateAt(2)); expect(await taskCount(s.id)).toBe(0);
    await run(dateAt(3)); expect(await taskCount(s.id)).toBe(1);
    await runDaily(env, frt, dateAt(5));
    expect(await row(s.id)).toMatchObject({ status: 'paused', pause_released_on: addDays(TODAY, 5) });
  });
  it('released reservation allows staff-assisted return with the original available schedule and no enrollment or pricing input', async () => {
    const { t, f, s } = await setup('+12125550182');
    await pause(s.id, 40); await agePause(s.id);
    expect(await usedWeeklyMinutes(env.DB, t)).toBe(0);
    const cur = await row(s.id);
    const originalSchedules = (await env.DB.prepare('SELECT weekday, start_local, tz FROM schedules WHERE subscription_id = ?1 AND deleted_at IS NULL ORDER BY weekday, start_local').bind(s.id).all()).results;
    const r = await req('POST', `/subscriptions/${s.id}/resume`, 'coordinator', { expected_updated_at: cur.updated_at });
    expect(r.status).toBe(200);
    const returned = r.json.subscription;
    expect(returned).toMatchObject({ status: 'active', child_id: f.childId, family_id: f.familyId, teacher_id: t, replaces_subscription_id: s.id, schedule_tz: cur.schedule_tz, pause_reservation_state: null });
    expect(returned.id).not.toBe(s.id);
    expect(returned.package.id).toBe(cur.package_id);
    expect(await row(returned.id)).toMatchObject({ agreed_amount: cur.agreed_amount, currency: cur.currency, price_list_id: cur.price_list_id, package_id: cur.package_id });
    const returnedSchedules = (await env.DB.prepare('SELECT weekday, start_local, tz FROM schedules WHERE subscription_id = ?1 AND deleted_at IS NULL ORDER BY weekday, start_local').bind(returned.id).all()).results;
    expect(returnedSchedules).toEqual(originalSchedules);
    expect(await row(s.id)).toMatchObject({ status: 'stopped', stop_reason_key: 'changed', pause_released_on: addDays(TODAY, -1) });
    expect(await usedWeeklyMinutes(env.DB, t)).toBe(60);
    expect(await n("SELECT COUNT(*) AS n FROM subscriptions WHERE child_id = ?1 AND status = 'active' AND deleted_at IS NULL", f.childId)).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM lessons WHERE subscription_id = ?1 AND status = 'scheduled' AND deleted_at IS NULL", returned.id)).toBeGreaterThan(0);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'subscription.resumed' AND json_extract(payload_json, '$.subscriptionId') = ?1 AND json_extract(payload_json, '$.replacesSubscriptionId') = ?2", returned.id, s.id)).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'subscription.created' AND json_extract(payload_json, '$.subscriptionId') = ?1", returned.id)).toBe(0);
    expect((await req('POST', `/subscriptions/${s.id}/resume`, 'coordinator', { expected_updated_at: cur.updated_at })).status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM subscriptions WHERE replaces_subscription_id = ?1', s.id)).toBe(1);
    const report = await hoursReport(env.DB, TODAY.slice(0, 7));
    expect(report.lost_hours).toBe(0); expect(report.students_stopped).toBe(0);
    expect(report.upgrade_hours).toBe(0); expect(report.reduction_hours).toBe(0);
  });
  it('normal re-booking checks still protect availability, capacity and conflicts without repricing', async () => {
    const { t, s } = await setup('+12125550173'); await pause(s.id, 40); await agePause(s.id);
    const g = await family('+12125550174');
    expect((await subscribe(g.childId, t)).status).toBe(201);
    const cur = await row(s.id);
    expect((await req('POST', `/subscriptions/${s.id}/resume`, 'sales', { expected_updated_at: cur.updated_at })).status).toBe(403);
    expect((await req('POST', `/subscriptions/${s.id}/resume`, 'coordinator', { expected_updated_at: cur.updated_at })).status).toBe(409);
    expect((await req('POST', `/subscriptions/${s.id}/resume`, 'coordinator', { schedules: schedule('21:00'), expected_updated_at: cur.updated_at })).status).toBe(409);
    expect(await row(s.id)).toMatchObject({ status: 'paused', pause_released_on: addDays(TODAY, -1) });
    const t2 = await teacher('u_teacher2', 60, true);
    const invalid = await req('POST', `/subscriptions/${s.id}/resume`, 'coordinator', { teacher_id: t2, schedules: schedule('10:00'), expected_updated_at: cur.updated_at });
    expect(invalid.status).toBe(409);
    const r = await req('POST', `/subscriptions/${s.id}/resume`, 'admin', { teacher_id: t2, schedules: schedule('20:00'), expected_updated_at: cur.updated_at });
    expect(r.status).toBe(200); expect(r.json.subscription).toMatchObject({ status: 'active', teacher_id: t2, replaces_subscription_id: s.id, agreed_amount: cur.agreed_amount, price_list_id: cur.price_list_id });
    expect(await row(s.id)).toMatchObject({ status: 'stopped', stop_reason_key: 'changed' });
    expect(await usedWeeklyMinutes(env.DB, t2)).toBe(60);
  });
  it('expired pauses release appointments even after a missed scheduled return, without counting churn', async () => {
    const { t, s } = await setup('+12125550175'); await pause(s.id, 3);
    // Pretend a previous generator prepared a future lesson before the daily return was missed.
    const f = await row(s.id), start = zonedToUtc(addDays(TODAY, 4), '19:00', CAIRO_TZ).toISOString();
    await env.DB.prepare(`INSERT INTO lessons (id, subscription_id, family_id, teacher_id, starts_at, duration_min, created_at, updated_at)
      VALUES ('fake_retained_lesson', ?1, ?2, ?3, ?4, 30, ?5, ?5)`).bind(s.id, f.family_id, t, start, new Date().toISOString()).run();
    await agePause(s.id);
    expect(await n("SELECT COUNT(*) AS n FROM lessons WHERE subscription_id = ?1 AND status = 'scheduled' AND deleted_at IS NULL AND starts_at > ?2", s.id, new Date().toISOString())).toBe(0);
    const report = await hoursReport(env.DB, TODAY.slice(0, 7));
    expect(report.closing_hours).toBeGreaterThan(0); expect(report.reserved_hours).toBe(0);
    expect(report.lost_hours).toBe(0); expect(report.erased_hours).toBe(0); expect(report.students_stopped).toBe(0);
    await runDaily(env, frt, new Date()); expect((await row(s.id)).status).toBe('paused');
  });
  it('a warning event delivered after release does not create a stale contact task', async () => {
    const { s } = await setup('+12125550176'); await pause(s.id, 40);
    await runEvery5m(env, frt, dateAt(23)); // persist warning event, do not dispatch it yet
    await runEvery5m(env, frt, dateAt(30)); await runOutbox(env, frt, dateAt(30));
    expect(await taskCount(s.id)).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE subscription_id = ?1 AND type_key = 'pause_hold_warning'", s.id)).toBe(0);
  });
  it('rejects a competing booking inserted after the released resume plan was validated', async () => {
    const { t, s } = await setup('+12125550178'); await pause(s.id, 40); await agePause(s.id);
    const g = await family('+12125550179'), cur = await row(s.id), real = env.DB;
    const proxy = Object.create(real) as D1Database, marked = new WeakSet<object>();
    let fired = false;
    proxy.prepare = (sql: string) => {
      const st = real.prepare(sql);
      if (sql.includes('INSERT INTO subscriptions')) {
        const bind = st.bind.bind(st);
        st.bind = (...args: unknown[]) => { const b = bind(...args); marked.add(b); return b; };
        marked.add(st);
      }
      return st;
    };
    proxy.batch = async (stmts) => {
      if (!fired && stmts.some((st) => marked.has(st as object))) {
        fired = true;
        const at = new Date().toISOString(), starts = zonedToUtc(D1, '19:00', CAIRO_TZ).toISOString();
        await real.prepare(`INSERT INTO trials (id, child_id, family_id, teacher_id, starts_at, duration_min, status, created_at, updated_at)
          VALUES ('fake_pause_resume_race', ?1, ?2, ?3, ?4, 30, 'booked', ?5, ?5)`).bind(g.childId, g.familyId, t, starts, at).run();
      }
      return real.batch(stmts);
    };
    const r = await req('POST', `/subscriptions/${s.id}/resume`, 'coordinator', { expected_updated_at: cur.updated_at }, { DB: proxy });
    expect(fired).toBe(true); expect(r.status).toBe(409);
    expect(await row(s.id)).toMatchObject({ status: 'paused', pause_released_on: addDays(TODAY, -1) });
    expect(await n('SELECT COUNT(*) AS n FROM subscriptions WHERE replaces_subscription_id = ?1', s.id)).toBe(0);
  });
  it('initializes legacy paused rows from the original pause date and releases overdue holds', async () => {
    const { t, s } = await setup('+12125550180'); await pause(s.id, 40);
    await env.DB.prepare(`UPDATE subscriptions SET paused_at = ?2, pause_id = NULL, pause_hold_until = NULL,
      pause_warning_on = NULL, pause_warned_at = NULL, pause_released_on = NULL WHERE id = ?1`).bind(s.id, dateAt(-31).toISOString()).run();
    await run(new Date()); await run(new Date());
    expect(await row(s.id)).toMatchObject({ status: 'paused', pause_hold_until: addDays(TODAY, -1), pause_released_on: addDays(TODAY, -1) });
    expect(await usedWeeklyMinutes(env.DB, t)).toBe(0);
  });
  it('resume cancels a warning and a later pause has its own dedupe identity', async () => {
    const { s } = await setup('+12125550181'); await pause(s.id, 40);
    const warnNow = async () => {
      await env.DB.prepare('UPDATE subscriptions SET pause_warning_on = ?2 WHERE id = ?1').bind(s.id, TODAY).run();
      await run(new Date());
    };
    await warnNow(); expect(await taskCount(s.id)).toBe(1);
    const first = await row(s.id);
    expect((await req('POST', `/subscriptions/${s.id}/resume`, 'coordinator', { expected_updated_at: first.updated_at })).status).toBe(200);
    await runOutbox(env, frt, new Date()); expect(await taskCount(s.id, 'cancelled')).toBe(1);
    await pause(s.id, 40); await warnNow();
    expect((await row(s.id)).pause_id).not.toBe(first.pause_id);
    expect(await taskCount(s.id)).toBe(1); expect(await taskCount(s.id, 'cancelled')).toBe(1);
  });
  it('respects opt-out and keeps erased families from returning', async () => {
    const { s, f } = await setup('+12125550177'); await pause(s.id, 40);
    const fam = (await req('GET', `/families/${f.familyId}`, 'admin')).json.family;
    const opt = await req('POST', `/families/${f.familyId}/opt-out`, 'admin', { opt_out: true, expected_updated_at: fam.updated_at });
    expect(opt.status).toBe(200); await run(dateAt(23)); expect(await taskCount(s.id)).toBe(0);
    const fresh = (await req('GET', `/families/${f.familyId}`, 'admin')).json.family;
    expect((await req('POST', `/families/${f.familyId}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: fresh.updated_at })).status).toBe(200);
    await runOutbox(env, frt, new Date());
    expect(await row(s.id)).toMatchObject({ status: 'stopped', stop_reason_key: 'erased' });
  });
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('a 30-day cron gap releases the expired hold and alerts instead of silently rebooking', async () => {
  const {s} = await setup(); await pause(s.id,5);
  await runDaily(env,frt,dateAt(30)); await run(dateAt(30));
  const current=await row(s.id); expect(current).toMatchObject({status:'paused',pause_released_on:addDays(TODAY,30)});
  const key='pause_return_review:'+current.pause_id;
  expect(await env.DB.prepare('SELECT type_key,scope,assignee_id,status FROM tasks WHERE dedupe_key=?1').bind(key).first()).toEqual({type_key:'system_alert',scope:'system',assignee_id:'role:admin',status:'open'});
  await run(dateAt(30)); expect(await n('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1',key)).toBe(1);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('periodic hold initialization precedes auto-resume while the reservation is still valid', async () => {
  const {s} = await setup(); await pause(s.id,5);
  await env.DB.prepare('UPDATE subscriptions SET pause_id=NULL,pause_hold_until=NULL,pause_warning_on=NULL,pause_warned_at=NULL,pause_released_on=NULL WHERE id=?1').bind(s.id).run();
  await run(dateAt(6)); expect((await row(s.id)).status).toBe('active');
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('more than 80 overdue pauses are released and alerted in bounded pages without starvation', async () => {
  const {s,f,t}=await setup(); await pause(s.id,20);
  const clock=dateAt(31), stamp=dateAt(0).toISOString();
  for(let start=0;start<80;start+=10){
    const stmts:D1PreparedStatement[]=[];
    for(let i=start;i<start+10;i++){
      const child='fake_pause_child_'+i, id='fake_pause_sub_'+i;
      stmts.push(env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES (?1,?2,'Fake child',?3,?3)").bind(child,f.familyId,stamp));
      stmts.push(env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,status,start_date,paused_at,pause_return_date,pause_id,pause_hold_until,pause_warning_on,schedule_tz,created_at,updated_at) SELECT ?1,?2,?3,?4,package_id,agreed_amount,currency,'paused',start_date,paused_at,pause_return_date,?1,pause_hold_until,pause_warning_on,schedule_tz,?5,?5 FROM subscriptions WHERE id=?6").bind(id,child,f.familyId,t,stamp,s.id));
    }
    await env.DB.batch(stmts);
  }
  const released=()=>n("SELECT COUNT(*) AS n FROM subscriptions WHERE status='paused' AND pause_released_on IS NOT NULL");
  const alerts=()=>n("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key LIKE 'pause_return_review:%'");
  await runDaily(env,frt,clock); expect(await released()).toBe(10); expect(await alerts()).toBe(10);
  for(let i=1;i<=8;i++)await run(new Date(clock.getTime()+i*5*60_000));
  expect(await released()).toBe(81); expect(await alerts()).toBe(81);
  await run(new Date(clock.getTime()+45*60_000)); expect(await alerts()).toBe(81);
  expect(await n("SELECT COUNT(*) AS n FROM subscriptions WHERE status='active'")).toBe(0);
},120000);

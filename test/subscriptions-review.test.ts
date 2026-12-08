// مهمة ٧ — مراجعة PR #8 (ChatGPT H-01..L-03 + قرار المالك نوفمبر ٢٠٢٦). بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, cairoToday, localDate, weekdayOf, zonedToUtc } from '../src/shared/time';
import { exactConflicts, occurrencesIn } from '../src/shared/recurring';
import { ACTIVE_PACKAGE_KEYS, STOP_REASON_KEYS } from '../src/modules/subscriptions/keys';
import { hoursReport, monthlyHours } from '../src/modules/subscriptions/queries';
import { computeStage } from '../src/modules/pipeline/queries';
import { handleScheduled, CRON_DAILY, CRON_EVERY_5_MIN } from '../src/worker/cron';
import { runOutbox } from '../src/worker/outbox';
import { runJobBatch } from '../src/worker/jobs';
import { TxImpl } from '../src/worker/tx';
import { def as subscriptionsDef } from '../src/modules/subscriptions/module';
import { API_ERROR_STATUS, ApiError } from '../src/contracts/api';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(seedSql()).run();
});

const NY = 'America/New_York';
const TODAY = localDate(new Date());
const D1 = addDays(TODAY, 1);
const at = (time: string, date = D1) => zonedToUtc(date, time, CAIRO_TZ).toISOString();
const flush = () => runOutbox(env, frt, new Date());
const PKG = (m: number, w: number) => `pkg_m${m}_w${w}`;
const nowIso = () => new Date().toISOString();

async function teacher(over: Record<string, unknown> = {}, user = 'u_teacher') {
  const r = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: user, ...over });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) {
    const s = await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
    if (s.status !== 201) throw new Error(`slot ${s.status}`);
  }
  return id;
}
async function family(phone: string) {
  const c = await createCard(phone, { timezone: NY });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  return { familyId: c.family.id, childId: (ch.json.children as any[])[0].id as string };
}
/** اشتراك ٢ في الأسبوع: يوم D1 ويوم D1+3 في نفس الوقت (بتوقيت القاهرة). */
const body = (childId: string, teacherId: string, m: number, time: string, over: Record<string, unknown> = {}) => ({
  child_id: childId, teacher_id: teacherId, package_id: PKG(m, 2), currency: 'USD', tz: CAIRO_TZ,
  schedules: [{ weekday: weekdayOf(D1), start_local: time }, { weekday: weekdayOf(addDays(D1, 3)), start_local: time }], ...over,
});
const subscribe = (childId: string, teacherId: string, m: number, time: string, over: Record<string, unknown> = {}, role: any = 'coordinator', e?: any) =>
  req('POST', '/subscriptions', role, body(childId, teacherId, m, time, over), e);
async function subscribed(childId: string, teacherId: string, m: number, time: string, over: Record<string, unknown> = {}) {
  const r = await subscribe(childId, teacherId, m, time, over);
  if (r.status !== 201) throw new Error(`subscribe ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.subscription as any;
}
const lessonsOf = (subId: string) => env.DB.prepare('SELECT * FROM lessons WHERE subscription_id = ?1 AND deleted_at IS NULL ORDER BY starts_at').bind(subId).all<any>().then((r) => r.results);
const subRow = (id: string) => env.DB.prepare('SELECT * FROM subscriptions WHERE id = ?1').bind(id).first<any>();
const fresh = async (id: string) => (await req('GET', `/subscriptions/${id}`, 'admin')).json.subscription;
const rawTrial = (childId: string, familyId: string, teacherId: string, startsAt: string) =>
  env.DB.prepare(`INSERT INTO trials (id, child_id, family_id, teacher_id, starts_at, duration_min, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 30, 'booked', ?6, ?6)`)
    .bind(`tr_raw_${startsAt}`, childId, familyId, teacherId, startsAt, nowIso()).run();
const cron = async () => {
  await handleScheduled(CRON_DAILY, env, frt);
  await handleScheduled(CRON_EVERY_5_MIN, env, frt);
};

/**
 * DB بيشغّل `before` مرة واحدة قبل الـ batch اللي فيه statement اتحضّر بـ SQL فيه `marker` (يعني الـ commit نفسه — بعد كل القراءات
 * والفحوصات). كده بنمثّل طلب تاني بيعمل commit بين الفحص والـ commit.
 */
function raceOn(marker: string, before: () => Promise<unknown>) {
  const real = env.DB;
  const proxy = Object.create(real) as D1Database;
  const marked = new WeakSet<object>();
  let fired = false;
  proxy.prepare = (sql: string) => {
    const st = real.prepare(sql);
    if (sql.includes(marker)) {
      const bind = st.bind.bind(st);
      st.bind = (...a: unknown[]) => {
        const b = bind(...a);
        marked.add(b);
        return b;
      };
      marked.add(st);
    }
    return st;
  };
  proxy.batch = async (stmts) => {
    if (!fired && stmts.some((x) => marked.has(x as object))) {
      fired = true;
      await before();
    }
    return real.batch(stmts);
  };
  return proxy;
}

/** تضارب متسجل: الحصص من D1+7 بتتولد تاني وفي تجربة (اتكتبت مباشرة) فوق ميعاد D1+7. */
async function withConflict() {
  const t = await teacher();
  const f = await family('+12125551101');
  const g = await family('+12125551102');
  const s = await subscribed(f.childId, t, 30, '19:00');
  await env.DB.prepare('UPDATE subscriptions SET lessons_generated_until = ?2 WHERE id = ?1').bind(s.id, addDays(D1, 6)).run();
  await env.DB.prepare('DELETE FROM lessons WHERE subscription_id = ?1 AND local_date >= ?2').bind(s.id, addDays(D1, 7)).run();
  await rawTrial(g.childId, g.familyId, t, at('19:00', addDays(D1, 7)));
  await cron();
  await flush();
  const c = (await req('GET', `/lesson-conflicts?subscription_id=${s.id}`, 'coordinator')).json.conflicts[0];
  return { t, f, g, s, c };
}

describe('الباقات (قرار المالك)', () => {
  it('١٢ باقة نشطة بس · الحصة الواحدة في الأسبوع مقفولة ومحجوزة · المدة/العدد ممنوع يتغير والمسح ممنوع', async () => {
    const active = (await env.DB.prepare('SELECT key FROM packages WHERE active = 1 ORDER BY key').all<{ key: string }>()).results.map((r) => r.key);
    expect(active).toEqual([...ACTIVE_PACKAGE_KEYS].sort());
    expect(active.length).toBe(12);
    expect(await n("SELECT COUNT(*) AS n FROM packages WHERE active = 0 AND lessons_per_week = 1")).toBe(3);
    await expect(env.DB.prepare("UPDATE packages SET lesson_minutes = 45 WHERE id = 'pkg_m30_w2'").run()).rejects.toThrow(/package_shape_locked/);
    await expect(env.DB.prepare("UPDATE packages SET lessons_per_week = 3 WHERE id = 'pkg_m30_w2'").run()).rejects.toThrow(/package_shape_locked/);
    await expect(env.DB.prepare("DELETE FROM packages WHERE id = 'pkg_m30_w1'").run()).rejects.toThrow(/package_no_delete/);
    const list = (await req('GET', '/subscriptions/packages', 'coordinator')).json.packages;
    expect(list.find((p: any) => p.key === 'm30_w1').active).toBe(false);
  });
});

describe('أسباب الإيقاف والملاحظة الاختيارية', () => {
  it('١١ مفتاح + changed للنظام · مفتاح قديم مرفوض · الملاحظة بحد أقصى ومتسجلة · الحدث مفيهوش الملاحظة', async () => {
    expect(STOP_REASON_KEYS.filter((k) => k !== 'changed' && k !== 'erased').length).toBe(11);
    const t = await teacher();
    const f = await family('+12125551111');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const stop = (b: Record<string, unknown>) => req('POST', `/subscriptions/${s.id}/stop`, 'coordinator', { expected_updated_at: s.updated_at, ...b });
    expect((await stop({ stop_reason_key: 'price' })).status).toBe(400);
    expect((await stop({ stop_reason_key: 'school_busy', note: 'x'.repeat(501) })).status).toBe(400);
    const r = await stop({ stop_reason_key: 'school_busy', note: 'Fake stop note' });
    expect(r.status).toBe(200);
    expect((await subRow(s.id)).stop_note).toBe('Fake stop note');
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'subscription.stopped' AND payload_json LIKE '%Fake stop note%'")).toBe(0);
  });

  it('ملاحظة الإيقاف المؤقت بتتسجل', async () => {
    const t = await teacher();
    const f = await family('+12125551112');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const p = await req('POST', `/subscriptions/${s.id}/pause`, 'coordinator', { return_date: addDays(TODAY, 5), note: 'Fake pause note', expected_updated_at: s.updated_at });
    expect(p.status).toBe(200);
    expect((await subRow(s.id)).pause_note).toBe('Fake pause note');
  });
});

describe('M-01: الحصة المتولدة مع بديل بتحجز وقت البديل', () => {
  it('جدول جديد للبديل فوقها ← 409 · وحذف إتاحة البديل تحتها ← 409 بالعدد', async () => {
    const t = await teacher();
    const t2 = await teacher({confirm_duplicate:true}, 'u_teacher2');
    const f = await family('+12125551121');
    const g = await family('+12125551122');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const l = (await lessonsOf(s.id))[0];
    expect((await req('POST', `/lessons/${l.id}/substitute`, 'coordinator', { teacher_id: t2, expected_updated_at: l.updated_at })).status).toBe(200);
    // جدول للبديل يوم D1 الساعة ٧ (ويوم تاني ٩) ← فوق الحصة اللي هو بديل فيها.
    const r = await req('POST', '/subscriptions', 'coordinator', {
      ...body(g.childId, t2, 30, '19:00'), schedules: [{ weekday: weekdayOf(D1), start_local: '19:00' }, { weekday: weekdayOf(addDays(D1, 1)), start_local: '21:00' }],
    });
    expect(r.status).toBe(409);
    const slot = (await env.DB.prepare('SELECT id, updated_at FROM teacher_availability WHERE teacher_id = ?1 AND weekday = ?2').bind(t2, weekdayOf(D1)).first<any>())!;
    const del = await req('DELETE', `/teachers/${t2}/availability/${slot.id}`, 'admin', { expected_updated_at: slot.updated_at });
    expect(del.status).toBe(409);
    expect(del.json.error).toMatchObject({ reason: 'teacher_unavailable', counts: { lessons: 1, schedules: 0 } });
    expect(del.json.error.message).toContain('حصة');
  });
});

describe('H-02: التوقيت الصيفي لكل تاريخ + فحص كل حصة وقت التوليد', () => {
  it('ساعة مش موجودة يوم تغيير التوقيت بتتأخر لقدام (زي التوليد) والفحص الفعلي بيشوفها', () => {
    // نيويورك ١٤ مارس ٢٠٢٧: ٠٢:٣٠ مش موجودة ← ٠٣:٣٠ EDT = ٠٧:٣٠Z. بعدها بأسبوع ٠٢:٣٠ EDT = ٠٦:٣٠Z.
    const ny = { ref: 'ny', weekday: 0, start: '02:30', minutes: 30, tz: NY };
    const utc = { ref: 'utc', weekday: 0, start: '07:30', minutes: 30, tz: 'UTC' };
    const a = Date.parse('2027-03-13T00:00:00Z');
    const b = Date.parse('2027-03-23T00:00:00Z');
    expect(occurrencesIn(ny, a, b).map((o) => new Date(o.start).toISOString())).toEqual(['2027-03-14T07:30:00.000Z', '2027-03-21T06:30:00.000Z']);
    expect(exactConflicts([ny], [utc], [[a, b]]).map((c) => c.date)).toEqual(['2027-03-14']);
  });

  it('التوليد بيفحص كل ميعاد: تجربة فوق ميعاد لسه متولدش ← تضارب متسجل + مهمة للتنسيق (مش حصة ضايعة ساكتة)', async () => {
    const { s, c } = await withConflict();
    expect(c).toMatchObject({ status: 'open', reason_key: 'teacher_busy', local_date: addDays(D1, 7), starts_at: at('19:00', addDays(D1, 7)) });
    const dates = (await lessonsOf(s.id)).map((l: any) => l.local_date);
    expect(dates).not.toContain(addDays(D1, 7));
    expect(dates).toContain(addDays(D1, 10));
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict' AND status = 'open' AND subscription_id = ?1", s.id)).toBe(1);
    // التوليد تاني مبيكررش التضارب ولا المهمة.
    await cron();
    await flush();
    expect(await n('SELECT COUNT(*) AS n FROM lesson_conflicts')).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict'")).toBe(1);
  });

  it('(ب) حصتين متضاربتين جوه نفس دفعة التوليد ← واحدة بتتعمل والتانية تضارب، والدفعة مبتفشلش', async () => {
    const t = await teacher();
    const a = await family('+12125551131');
    const b = await family('+12125551132');
    const at0 = nowIso();
    for (const [sid, fam] of [['sub_ba', a], ['sub_bb', b]] as const) {
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO subscriptions (id, child_id, family_id, teacher_id, package_id, agreed_amount, currency, start_date, schedule_tz, created_at, updated_at)
          VALUES (?1, ?2, ?3, ?4, 'pkg_m30_w2', 1000, 'USD', ?5, 'Africa/Cairo', ?6, ?6)`).bind(sid, fam.childId, fam.familyId, t, TODAY, at0),
        env.DB.prepare(`INSERT INTO schedules (id, subscription_id, weekday, start_local, tz, created_at, updated_at) VALUES (?1, ?2, ?3, '19:00', 'Africa/Cairo', ?4, ?4)`).bind(`${sid}_1`, sid, weekdayOf(D1), at0),
        env.DB.prepare(`INSERT INTO schedules (id, subscription_id, weekday, start_local, tz, created_at, updated_at) VALUES (?1, ?2, ?3, '19:00', 'Africa/Cairo', ?4, ?4)`).bind(`${sid}_2`, sid, weekdayOf(addDays(D1, 3)), at0),
      ]);
    }
    await cron();
    expect((await lessonsOf('sub_ba')).length).toBe(4);
    expect((await lessonsOf('sub_bb')).length).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM lesson_conflicts WHERE subscription_id = 'sub_bb' AND status = 'open'")).toBe(4);
    expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE type = 'subscriptions.generateLessons' AND status = 'done'")).toBe(1);
  });
});

describe('M-03: حل التضارب', () => {
  it('تعويض في ميعاد تاني ← حصة واحدة + التضارب اتحل + المهمة done · حل تاني ← 409', async () => {
    const { s, c } = await withConflict();
    const r = await req('POST', `/lesson-conflicts/${c.id}/resolve`, 'coordinator', { action: 'makeup', starts_at: at('21:00', addDays(D1, 7)), expected_updated_at: c.updated_at });
    expect(r.status).toBe(200);
    expect(r.json.conflict).toMatchObject({ status: 'resolved', resolution_key: 'makeup' });
    expect((await lessonsOf(s.id)).some((l: any) => l.starts_at === at('21:00', addDays(D1, 7)) && l.schedule_id === null)).toBe(true);
    await flush();
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict' AND status = 'done'")).toBe(1);
    expect((await req('POST', `/lesson-conflicts/${c.id}/resolve`, 'coordinator', { action: 'dismiss', expected_updated_at: r.json.conflict.updated_at })).status).toBe(409);
  });

  it('إعادة التوليد في الميعاد الأصلي ← مرفوضة طول ما هو مشغول، ومسموحة بعد ما يفضى', async () => {
    const { s, c } = await withConflict();
    expect((await req('POST', `/lesson-conflicts/${c.id}/resolve`, 'coordinator', { action: 'regenerate', expected_updated_at: c.updated_at })).status).toBe(409);
    await env.DB.prepare("UPDATE trials SET status = 'cancelled' WHERE id LIKE 'tr_raw_%'").run();
    const r = await req('POST', `/lesson-conflicts/${c.id}/resolve`, 'coordinator', { action: 'regenerate', expected_updated_at: c.updated_at });
    expect(r.status).toBe(200);
    expect((await lessonsOf(s.id)).find((l: any) => l.local_date === addDays(D1, 7))).toMatchObject({ starts_at: at('19:00', addDays(D1, 7)) });
  });

  it('(د) حلّين في نفس اللحظة ← واحد بس بيعدي وحصة تعويض واحدة بس', async () => {
    const { s, c } = await withConflict();
    const resolve = (time: string, e?: any) => req('POST', `/lesson-conflicts/${c.id}/resolve`, 'coordinator', { action: 'makeup', starts_at: at(time, addDays(D1, 7)), expected_updated_at: c.updated_at }, e);
    let inner = 0;
    const outer = await resolve('21:00', { DB: raceOn("UPDATE lesson_conflicts SET status = 'resolved'", async () => (inner = (await resolve('22:00')).status)) });
    expect(inner).toBe(200);
    expect(outer.status).toBe(409);
    expect((await lessonsOf(s.id)).filter((l: any) => l.schedule_id === null).length).toBe(1);
  });

  it('الإيقاف بيلغي التضاربات المفتوحة والمهمة بتتلغي', async () => {
    const { s } = await withConflict();
    const cur = await fresh(s.id);
    expect((await req('POST', `/subscriptions/${s.id}/stop`, 'coordinator', { stop_reason_key: 'other', expected_updated_at: cur.updated_at })).status).toBe(200);
    expect(await n("SELECT COUNT(*) AS n FROM lesson_conflicts WHERE status = 'cancelled' AND resolution_key = 'subscription_closed'")).toBe(1);
    await flush();
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict' AND status = 'cancelled'")).toBe(1);
  });
});

describe('M-02: رجوع بدري من الإيقاف', () => {
  it('إيقاف ← التوليد اليومي (من تاريخ الرجوع) ← رجوع بدري ← مفيش فجوة ولا تكرار', async () => {
    const t = await teacher();
    const f = await family('+12125551141');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const all = (await lessonsOf(s.id)).map((l: any) => l.local_date);
    const p = await req('POST', `/subscriptions/${s.id}/pause`, 'coordinator', { return_date: addDays(TODAY, 10), expected_updated_at: s.updated_at });
    expect(p.status).toBe(200);
    await cron(); // بيولّد للموقوف من تاريخ الرجوع ويقدّم الـ watermark
    expect((await lessonsOf(s.id)).every((l: any) => l.local_date >= addDays(TODAY, 10))).toBe(true);
    const r = await req('POST', `/subscriptions/${s.id}/resume`, 'coordinator', { expected_updated_at: (await fresh(s.id)).updated_at });
    expect(r.status).toBe(200);
    expect((await lessonsOf(s.id)).map((l: any) => l.local_date)).toEqual(all);
    expect((await subRow(s.id)).lessons_generated_until).toBe(addDays(TODAY, 13));
  });
});

describe('M-04: التقرير الشهري', () => {
  it('إيقاف يوم ١ في الشهر + استبدال في نفس اليوم + باقة اتقللت · الافتتاحي + المضاف − الواقف = الختامي · churn الطلاب', async () => {
    const at0 = '2026-01-01T00:00:00.000Z';
    const fam = await family('+12125551151');
    const kids: string[] = [fam.childId];
    for (let i = 0; i < 3; i++) {
      const ch = await req('POST', `/families/${fam.familyId}/children`, 'admin', { name: `Fake Child ${i}` });
      kids.push((ch.json.children as any[]).map((x) => x.id).find((id: string) => !kids.includes(id)));
    }
    await env.DB.prepare(`INSERT INTO teachers (id, name, gender, max_weekly_minutes, created_at, updated_at) VALUES ('tch_h', 'Fake Teacher', 'male', 600, ?1, ?1)`).bind(at0).run();
    const ins = (id: string, kid: string, pkg: string, start: string, end: string | null, reason: string | null, replaces: string | null = null, status?: string) =>
      env.DB.prepare(`INSERT INTO subscriptions (id, child_id, family_id, teacher_id, package_id, agreed_amount, currency, status, start_date, end_date, stop_reason_key,
        pause_return_date, replaces_subscription_id, schedule_tz, created_at, updated_at) VALUES (?1, ?2, ?3, 'tch_h', ?4, 1000, 'USD', ?5, ?6, ?7, ?8, ?9, ?10, 'Africa/Cairo', ?11, ?11)`)
        .bind(id, kid, fam.familyId, pkg, status ?? (end ? 'stopped' : 'active'), start, end, reason, status === 'paused' ? '2027-02-10' : null, replaces, at0).run();
    await ins('x', kids[0]!, PKG(30, 2), '2026-12-01', '2027-01-01', 'price_too_high'); // وقف يوم ١ يناير
    await ins('y_a', kids[1]!, PKG(45, 2), '2026-11-01', '2027-01-05', 'changed');
    await ins('y_b', kids[1]!, PKG(45, 3), '2027-01-05', null, null, 'y_a'); // زيادة
    await ins('z_a', kids[2]!, PKG(60, 4), '2026-11-01', '2027-01-07', 'changed');
    await ins('z_b', kids[2]!, PKG(60, 2), '2027-01-07', null, null, 'z_a'); // تقليل — مش طالب ضايع
    await ins('w', kids[3]!, PKG(30, 2), '2027-01-03', '2027-01-03', 'other'); // بدأ ووقف في نفس اليوم
    await ins('p', kids[3]!, PKG(30, 3), '2026-10-01', null, null, null, 'paused'); // إيقاف مؤقت — مش churn
    const r = await hoursReport(env.DB, '2027-01');
    const h = monthlyHours;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    expect(r.opening_hours).toBe(r2(h(30, 2) + h(45, 2) + h(60, 4) + h(30, 3)));
    expect(r.lost_hours).toBe(r2(h(30, 2) + h(30, 2)));
    expect(r.reduction_hours).toBe(r2(h(60, 4) - h(60, 2)));
    expect(r.upgrade_hours).toBe(r2(h(45, 3) - h(45, 2)));
    expect(r.new_hours).toBe(r2(h(30, 2)));
    expect(r.closing_hours).toBe(r2(h(45, 3) + h(60, 2) + h(30, 3)));
    expect(r2(r.opening_hours + r.added_hours - r.stopped_hours)).toBeCloseTo(r.closing_hours, 1);
    expect(r).toMatchObject({ students_active_start: 4, students_stopped: 1, student_churn_percent: 25 });
    expect(r.taught_hours).toBe(0);
    expect(r.billable_hours).toBeNull();
  });
});

describe('M-05 / (٦): تنبيه حد الساعات', () => {
  it('حدث متأخر بعد ما الاستهلاك نزل تحت النسبة ← مفيش مهمة', async () => {
    const t = await teacher({ max_weekly_minutes: 200 });
    const a = await family('+12125551161');
    await subscribed(a.childId, t, 60, '17:00'); // ١٢٠ = ٦٠٪
    // حدث عبور قديم لسه pending (اتولد وقت ما كان ٩٠٪، وبعدها اشتراك وقف).
    const at0 = nowIso();
    await env.DB.prepare(`INSERT INTO events (id, name, payload_json, emitted_by, at, status, updated_at) VALUES ('ev_late_cap', 'teacher.nearCapacity', ?1, 'test', ?2, 'pending', ?2)`)
      .bind(JSON.stringify({ teacherId: t, usedMinutes: 180, maxMinutes: 200 }), at0).run();
    await flush();
    expect(await n("SELECT status AS n FROM events WHERE id = 'ev_late_cap'")).toBe('done');
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'teacher_near_capacity'")).toBe(0);
  });

  it('عبور تاني والمهمة الأولى لسه مفتوحة ← مهمة واحدة بس', async () => {
    const t = await teacher({ max_weekly_minutes: 200 });
    const [a, b, c] = [await family('+12125551163'), await family('+12125551164'), await family('+12125551165')];
    await subscribed(a.childId, t, 60, '17:00');
    const s2 = await subscribed(b.childId, t, 30, '18:00');
    await flush();
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'teacher_near_capacity' AND status = 'open'")).toBe(1);
    await req('POST', `/subscriptions/${s2.id}/stop`, 'coordinator', { stop_reason_key: 'other', expected_updated_at: s2.updated_at });
    await subscribed(c.childId, t, 30, '19:00'); // عبر تاني
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'teacher.nearCapacity'")).toBe(2);
    await flush();
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'teacher_near_capacity'")).toBe(1);
  });
});

describe('M-06: تعطيل حساب المدرس وتعليق الطوارئ', () => {
  it('تعطيل الحساب أو تغيير دوره وعليه حجوزات ← 409 بالعدد', async () => {
    const t = await teacher();
    const f = await family('+12125551171');
    await subscribed(f.childId, t, 30, '19:00');
    const off = await req('PATCH', '/users/u_teacher', 'owner', { active: false });
    expect(off.status).toBe(409);
    expect(off.json.error).toMatchObject({ reason: 'teacher_unavailable', counts: { lessons: 4, subscriptions: 1 } });
    expect((await req('PATCH', '/users/u_teacher', 'owner', { role: 'coordinator' })).status).toBe(409);
    expect((await req('PATCH', '/users/u_teacher', 'owner', { name: 'Fake Renamed' })).status).toBe(200);
  });

  it('تعليق طوارئ (الإدارة): الوصول والحجز الجديد بيقفوا فورًا، الحجوزات والسجل بيفضلوا، الجلسات بتتقفل، مهمة توزيع واحدة', async () => {
    const t = await teacher();
    const f = await family('+12125551172');
    const g = await family('+12125551173');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const prof = (await req('GET', `/teachers/${t}`, 'admin')).json.teacher;
    const v0 = (await env.DB.prepare("SELECT auth_version FROM users WHERE id = 'u_teacher'").first<{ auth_version: number }>())!.auth_version;
    expect((await req('POST', `/teachers/${t}/suspend`, 'coordinator', { reason_key: 'conduct', note: 'Fake reason', expected_updated_at: prof.updated_at })).status).toBe(403);
    expect((await req('POST', `/teachers/${t}/suspend`, 'admin', { reason_key: 'conduct', expected_updated_at: prof.updated_at })).status).toBe(400);
    const r = await req('POST', `/teachers/${t}/suspend`, 'admin', { reason_key: 'conduct', note: 'Fake written reason', expected_updated_at: prof.updated_at });
    expect(r.status).toBe(200);
    expect(r.json.teacher.active).toBe(false);
    expect((await req('GET', '/lessons', 'teacher')).json.lessons).toEqual([]);
    expect((await req('POST', '/trials', 'sales', { child_id: g.childId, teacher_id: t, starts_at: at('21:00'), duration_min: 30 })).status).toBe(409);
    expect((await lessonsOf(s.id)).length).toBe(4);
    expect((await subRow(s.id)).status).toBe('active');
    await flush();
    await flush();
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'teacher_reassign' AND teacher_id = ?1 AND status = 'open'", t)).toBe(1);
    expect((await env.DB.prepare("SELECT auth_version FROM users WHERE id = 'u_teacher'").first<{ auth_version: number }>())!.auth_version).toBeGreaterThan(v0);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'teachers' AND action = 'emergency_suspend'")).toBe(1);
    // بعد التعليق ← تعطيل الحساب نفسه مسموح.
    expect((await req('PATCH', '/users/u_teacher', 'owner', { active: false })).status).toBe(200);
  });
});

describe('L-01: الاشتراك والمرحلة', () => {
  it('اشتراك ← «مشترك (مستني الدفع)» · كارت اتقفل خسارة بعد الاشتراك ← حدث متأخر مبيفتحوش', async () => {
    const t = await teacher();
    const f = await family('+12125551181');
    await subscribed(f.childId, t, 30, '19:00');
    await flush();
    expect((await computeStage(env.DB, f.familyId)).stage_key).toBe('subscribed_unpaid');
    const g = await family('+12125551182');
    await subscribed(g.childId, t, 30, '21:00');
    const cur = await computeStage(env.DB, g.familyId);
    const mv = await req('POST', `/pipeline/families/${g.familyId}/move`, 'admin', { to_stage_key: 'lost', reason_key: 'price', expected_last_history_id: cur.last_history_id });
    expect(mv.status).toBe(200);
    await flush();
    expect((await computeStage(env.DB, g.familyId)).stage_key).toBe('lost');
  });
});

describe('(أ) و(ج): السباقات', () => {
  it('اشتراك جديد وتجربة بعد الأفق في نفس الميعاد في نفس اللحظة ← واحد بس بيعدي (في الاتجاهين)', async () => {
    const t = await teacher();
    const [a, b, c, d] = [await family('+12125551191'), await family('+12125551192'), await family('+12125551193'), await family('+12125551194')];
    const trial = (childId: string, e?: any) => req('POST', '/trials', 'sales', { child_id: childId, teacher_id: t, starts_at: at('19:00', addDays(D1, 21)), duration_min: 30 }, e);
    let inner = 0;
    const s = await subscribe(a.childId, t, 30, '19:00', {}, 'coordinator', { DB: raceOn('INSERT INTO subscriptions', async () => (inner = (await trial(b.childId)).status)) });
    expect(inner).toBe(201);
    expect(s.status).toBe(409);
    // العكس: الاشتراك بيعمل commit بين فحص التجربة والـ commit بتاعها.
    await env.DB.prepare("UPDATE trials SET status = 'cancelled'").run();
    const tr = await trial(c.childId, { DB: raceOn('INSERT INTO trials', async () => (inner = (await subscribe(d.childId, t, 30, '19:00')).status)) });
    expect(inner).toBe(201);
    expect(tr.status).toBe(409);
  });

  it('تأجيل حصة والإيقاف في نفس اللحظة ← التأجيل بيترفض · والعكس ← الإيقاف بيشيل الحصة الجديدة', async () => {
    const t = await teacher();
    const f = await family('+12125551195');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const [l1, l2] = await lessonsOf(s.id);
    const stop = (e?: any) => req('POST', `/subscriptions/${s.id}/stop`, 'coordinator', { stop_reason_key: 'other', expected_updated_at: s.updated_at }, e);
    const resched = (l: any, e?: any) => req('POST', `/lessons/${l.id}/reschedule`, 'coordinator', { starts_at: at('21:00', addDays(D1, 1)), changed_by_party: 'family', expected_updated_at: l.updated_at }, e);
    let inner = 0;
    const r = await resched(l1, { DB: raceOn("UPDATE lessons SET status = 'rescheduled'", async () => (inner = (await stop()).status)) });
    expect(inner).toBe(200);
    expect(r.status).toBe(409);
    expect((await lessonsOf(s.id)).length).toBe(0);
    // العكس (اشتراك تاني): التأجيل بيعمل commit الأول ← الإيقاف بيشيله.
    const g = await family('+12125551196');
    const s2 = await subscribed(g.childId, t, 30, '20:00');
    const [m1] = await lessonsOf(s2.id);
    const out = await req('POST', `/subscriptions/${s2.id}/stop`, 'coordinator', { stop_reason_key: 'other', expected_updated_at: s2.updated_at }, {
      DB: raceOn("status = 'stopped'", async () => (inner = (await req('POST', `/lessons/${m1.id}/reschedule`, 'coordinator', { starts_at: at('22:00', addDays(D1, 1)), changed_by_party: 'family', expected_updated_at: m1.updated_at })).status)),
    });
    expect(inner).toBe(201);
    expect(out.status).toBe(200);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM lessons WHERE subscription_id = ?1 AND status = 'scheduled' AND deleted_at IS NULL").bind(s2.id).first<{ n: number }>())!.n).toBe(0);
    void l2;
  });
});

// ===== المراجعة التانية (على 8666b20) =====

describe('H-04: تغيير الباقة بنفس المواعيد ونفس المدرس', () => {
  it('٣٠ ← ٤٥ دقيقة بنفس الأيام والساعات ← بيعدي (مش 409 كاذب) · الحصص القديمة اتشالت والجديدة في نفس المواعيد', async () => {
    const t = await teacher();
    const f = await family('+12125551201');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const before = (await lessonsOf(s.id)).map((l: any) => l.starts_at);
    const r = await req('POST', `/subscriptions/${s.id}/change`, 'coordinator', { package_id: PKG(45, 2), expected_updated_at: s.updated_at });
    expect(r.status).toBe(201);
    expect(await lessonsOf(s.id)).toEqual([]);
    const now = await lessonsOf(r.json.subscription.id);
    expect(now.map((l: any) => l.starts_at)).toEqual(before);
    expect(now.every((l: any) => l.duration_min === 45)).toBe(true);
  });

  it('حصة من اللي هتتشال اتغيرت بين الفحص والـ commit ← الطلب كله بيترفض (الاستثناء متطابق مع اللي بيتشال بالظبط)', async () => {
    const t = await teacher();
    const f = await family('+12125551202');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const first = (await lessonsOf(s.id))[0];
    const r = await req('POST', `/subscriptions/${s.id}/change`, 'coordinator', { package_id: PKG(45, 2), expected_updated_at: s.updated_at }, {
      DB: raceOn("UPDATE subscriptions SET status = 'stopped', stop_reason_key", () => env.DB.prepare("UPDATE lessons SET status = 'cancelled', changed_by_party = 'academy' WHERE id = ?1").bind(first.id).run()),
    });
    expect(r.status).toBe(409);
    expect((await subRow(s.id)).status).toBe('active');
  });
});

describe('قرار أحمد: تضارب معروف وقت الإنشاء ← 409 مش تضارب متسجل', () => {
  it('حصة موجودة فوق ميعاد من المواعيد (اللي فحص الجدول مبيشوفهاش) ← 409 ومفيش lesson_conflicts ولا اشتراك', async () => {
    const t = await teacher();
    const a = await family('+12125551211');
    const b = await family('+12125551212');
    const other = await subscribed(a.childId, t, 30, '17:00');
    // حصة متولدة (schedule_id) للاشتراك التاني بس في ميعاد مختلف عن جدوله (صف وهمي) — بتحجز المدرس فعلًا.
    const sched = (await env.DB.prepare('SELECT id FROM schedules WHERE subscription_id = ?1 LIMIT 1').bind(other.id).first<{ id: string }>())!.id;
    await env.DB.prepare(`INSERT INTO lessons (id, subscription_id, family_id, schedule_id, local_date, teacher_id, starts_at, duration_min, status, created_at, updated_at)
      VALUES ('ls_raw_strict', ?1, ?2, ?3, ?4, ?5, ?6, 30, 'scheduled', ?7, ?7)`).bind(other.id, a.familyId, sched, addDays(D1, 3), t, at('20:00', addDays(D1, 3)), nowIso()).run();
    const r = await subscribe(b.childId, t, 30, '20:00');
    expect(r.status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM lesson_conflicts')).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM subscriptions WHERE child_id = ?1', b.childId)).toBe(0);
  });
});

describe('M-07: التوليد بيتأكد إن المدرس قابل للحجز والميعاد جوه إتاحته', () => {
  it('ملف متعلق ← مفيش حصص ولا تضاربات والـ watermark مبيتقدمش · بعد الرجوع ← التوليد يكمل', async () => {
    const t = await teacher();
    const f = await family('+12125551221');
    const s = await subscribed(f.childId, t, 30, '19:00');
    await env.DB.prepare('UPDATE subscriptions SET lessons_generated_until = ?2 WHERE id = ?1').bind(s.id, addDays(D1, 6)).run();
    await env.DB.prepare('DELETE FROM lessons WHERE subscription_id = ?1 AND local_date >= ?2').bind(s.id, addDays(D1, 7)).run();
    await env.DB.prepare('UPDATE teachers SET active = 0 WHERE id = ?1').bind(t).run();
    await cron();
    expect((await lessonsOf(s.id)).length).toBe(2);
    expect(await n('SELECT COUNT(*) AS n FROM lesson_conflicts')).toBe(0);
    expect((await subRow(s.id)).lessons_generated_until).toBe(addDays(D1, 6));
    await env.DB.prepare('UPDATE teachers SET active = 1 WHERE id = ?1').bind(t).run();
    await env.DB.prepare('DELETE FROM jobs').run();
    await cron();
    expect((await lessonsOf(s.id)).length).toBe(4);
  });

  it('ميعاد بقى برّا الإتاحة ← تضارب teacher_unavailable + مهمة (مش حصة برّا مواعيد المدرس)', async () => {
    const t = await teacher();
    const f = await family('+12125551222');
    const s = await subscribed(f.childId, t, 30, '19:00');
    await env.DB.prepare('UPDATE subscriptions SET lessons_generated_until = ?2 WHERE id = ?1').bind(s.id, addDays(D1, 6)).run();
    await env.DB.prepare('DELETE FROM lessons WHERE subscription_id = ?1 AND local_date >= ?2').bind(s.id, addDays(D1, 7)).run();
    // صف وهمي: إتاحة يوم D1+7 اتقصّت (زي ما يحصل بعد تغيير توقيت في سنة جاية) — من غير المرور على حماية الإتاحة.
    await env.DB.prepare("UPDATE teacher_availability SET end_local = '18:00' WHERE teacher_id = ?1 AND weekday = ?2").bind(t, weekdayOf(addDays(D1, 7))).run();
    await cron();
    await flush();
    expect(await env.DB.prepare('SELECT reason_key, status, local_date FROM lesson_conflicts').first()).toMatchObject({ reason_key: 'teacher_unavailable', status: 'open', local_date: addDays(D1, 7) });
    expect((await lessonsOf(s.id)).map((l: any) => l.local_date)).not.toContain(addDays(D1, 7));
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict' AND status = 'open'")).toBe(1);
  });
});

describe('M-08: التضارب والتوليد من تاني', () => {
  const rewind = (subId: string) => env.DB.prepare('UPDATE subscriptions SET lessons_generated_until = ?2 WHERE id = ?1').bind(subId, addDays(D1, 6)).run();

  it('تضارب اتحل بتعويض + الميعاد فضي + التوليد رجع للتاريخ ده ← مفيش حصة تانية (مفيش تكرار مع التعويض)', async () => {
    const { s, c } = await withConflict();
    expect((await req('POST', `/lesson-conflicts/${c.id}/resolve`, 'coordinator', { action: 'makeup', starts_at: at('21:00', addDays(D1, 7)), expected_updated_at: c.updated_at })).status).toBe(200);
    await env.DB.prepare("UPDATE trials SET status = 'cancelled' WHERE id LIKE 'tr_raw_%'").run();
    await rewind(s.id);
    await env.DB.prepare('DELETE FROM jobs').run();
    await cron();
    const d7 = (await lessonsOf(s.id)).filter((l: any) => l.starts_at.startsWith(addDays(D1, 7).slice(0, 10)) || l.local_date === addDays(D1, 7));
    expect(d7.length).toBe(1);
    expect(d7[0].schedule_id).toBe(null);
  });

  it('تضارب مفتوح + الميعاد فضي ← الحصة بتتولد والتضارب بيتقفل regenerated والمهمة done (atomic)', async () => {
    const { s, c } = await withConflict();
    await env.DB.prepare("UPDATE trials SET status = 'cancelled' WHERE id LIKE 'tr_raw_%'").run();
    await rewind(s.id);
    await env.DB.prepare('DELETE FROM jobs').run();
    await cron();
    await flush();
    const row = await env.DB.prepare('SELECT * FROM lesson_conflicts WHERE id = ?1').bind(c.id).first<any>();
    expect(row).toMatchObject({ status: 'resolved', resolution_key: 'regenerated' });
    const l = (await lessonsOf(s.id)).find((x: any) => x.local_date === addDays(D1, 7));
    expect(l.id).toBe(row.resolved_lesson_id);
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict' AND status = 'done'")).toBe(1);
  });
});

describe('M-09: تغيير الاشتراك بيفحص المتأجلة والتعويض بتاعته', () => {
  it('حصة تعويض للاشتراك القديم (بتفضل بعد التغيير) في الميعاد الجديد ← 409', async () => {
    const t = await teacher();
    const f = await family('+12125551231');
    const s = await subscribed(f.childId, t, 30, '19:00');
    await env.DB.prepare(`INSERT INTO lessons (id, subscription_id, family_id, teacher_id, starts_at, duration_min, status, created_at, updated_at)
      VALUES ('ls_raw_makeup', ?1, ?2, ?3, ?4, 30, 'scheduled', ?5, ?5)`).bind(s.id, f.familyId, t, at('21:00', addDays(D1, 3)), nowIso()).run();
    const schedules = [{ weekday: weekdayOf(D1), start_local: '21:00' }, { weekday: weekdayOf(addDays(D1, 3)), start_local: '21:00' }];
    expect((await req('POST', `/subscriptions/${s.id}/change`, 'coordinator', { schedules, expected_updated_at: s.updated_at })).status).toBe(409);
    // ميعاد تاني فاضي ← عادي، والتعويض فاضل.
    const ok = await req('POST', `/subscriptions/${s.id}/change`, 'coordinator', { schedules: schedules.map((x) => ({ ...x, start_local: '22:00' })), expected_updated_at: s.updated_at });
    expect(ok.status).toBe(201);
    expect(await n("SELECT COUNT(*) AS n FROM lessons WHERE id = 'ls_raw_makeup' AND deleted_at IS NULL")).toBe(1);
  });
});

describe('M-10: إخفاء الهوية والتضاربات', () => {
  it('إخفاء الكارت ← التضارب المفتوح بيتلغي (family_anonymized) ومهمته بتتلغي', async () => {
    const { f, c } = await withConflict();
    const fam = (await req('GET', `/families/${f.familyId}`, 'admin')).json.family;
    expect((await req('POST', `/families/${f.familyId}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: fam.updated_at })).status).toBe(200);
    await flush();
    await flush();
    expect(await env.DB.prepare('SELECT status, resolution_key FROM lesson_conflicts WHERE id = ?1').bind(c.id).first()).toEqual({ status: 'cancelled', resolution_key: 'family_anonymized' });
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict' AND status = 'open'")).toBe(0);
  });

  it('حدث تضارب متأخر على كارت اتخفى ← مفيش مهمة', async () => {
    const t = await teacher();
    const f = await family('+12125551241');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const sched = (await env.DB.prepare('SELECT id FROM schedules WHERE subscription_id = ?1 LIMIT 1').bind(s.id).first<{ id: string }>())!.id;
    const at0 = nowIso();
    await env.DB.prepare(`INSERT INTO lesson_conflicts (id, subscription_id, family_id, schedule_id, local_date, teacher_id, starts_at, duration_min, reason_key, status, opened_at, created_at, updated_at)
      VALUES ('lc_late', ?1, ?2, ?3, ?4, ?5, ?6, 30, 'teacher_busy', 'open', ?7, ?7, ?7)`).bind(s.id, f.familyId, sched, addDays(D1, 14), t, at('19:00', addDays(D1, 14)), at0).run();
    const fam = (await req('GET', `/families/${f.familyId}`, 'admin')).json.family;
    expect((await req('POST', `/families/${f.familyId}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: fam.updated_at })).status).toBe(200);
    await flush();
    // حدث «open» اتأخر عن الإخفاء (التضارب لسه مفتوح من وجهة نظره) — صف وهمي بيرجّع الحالة عشان نختبر شرط الكارت لوحده.
    await env.DB.prepare("UPDATE lesson_conflicts SET status = 'open', resolution_key = NULL, resolved_at = NULL WHERE id = 'lc_late'").run();
    await env.DB.prepare(`INSERT INTO events (id, name, payload_json, emitted_by, at, status, updated_at) VALUES ('ev_late_lc', 'lesson.generationConflict', ?1, 'test', ?2, 'pending', ?2)`)
      .bind(JSON.stringify({ conflictId: 'lc_late', subscriptionId: s.id, familyId: f.familyId, teacherId: t, status: 'open', openedAt: at0 }), at0).run();
    await flush();
    expect(await n("SELECT status AS n FROM events WHERE id = 'ev_late_lc'")).toBe('done');
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict'")).toBe(0);
  });
});

describe('L-05: ملاحظات الإيقاف في الرد', () => {
  it('الإدارة والتنسيق بيشوفوها · المبيعات والمدرس لأ', async () => {
    const t = await teacher();
    const f = await family('+12125551251');
    const s = await subscribed(f.childId, t, 30, '19:00');
    expect((await req('POST', `/subscriptions/${s.id}/stop`, 'coordinator', { stop_reason_key: 'school_busy', note: 'Fake stop note', expected_updated_at: s.updated_at })).status).toBe(200);
    for (const role of ['admin', 'coordinator'] as const) expect((await req('GET', `/subscriptions/${s.id}`, role)).json.subscription.stop_note).toBe('Fake stop note');
    for (const role of ['sales', 'teacher'] as const) {
      const v = (await req('GET', `/subscriptions/${s.id}`, role)).json.subscription;
      expect(v).toBeDefined();
      expect('stop_note' in v).toBe(false);
    }
    const list = (await req('GET', `/subscriptions?child_id=${f.childId}`, 'sales')).json.subscriptions;
    expect(list.length).toBe(1);
    expect('stop_note' in list[0]).toBe(false);
  });
});

describe('M-11: حدث التضارب قبل نقل الدمج', () => {
  it('تضارب على كارت اتدمج وحدثه اشتغل قبل handler الدمج بتاع الاشتراكات ← المهمة بتتعمل (الحكم على الكارت النهائي)', async () => {
    const t = await teacher();
    const f = await family('+12125551261');
    const g = await family('+12125551262');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const sched = (await env.DB.prepare('SELECT id FROM schedules WHERE subscription_id = ?1 LIMIT 1').bind(s.id).first<{ id: string }>())!.id;
    const at0 = nowIso();
    await env.DB.prepare(`INSERT INTO lesson_conflicts (id, subscription_id, family_id, schedule_id, local_date, teacher_id, starts_at, duration_min, reason_key, status, opened_at, created_at, updated_at)
      VALUES ('lc_merge', ?1, ?2, ?3, ?4, ?5, ?6, 30, 'teacher_busy', 'open', ?7, ?7, ?7)`).bind(s.id, f.familyId, sched, addDays(D1, 14), t, at('19:00', addDays(D1, 14)), at0).run();
    // الحدث متسجل قبل الدمج ← الـ outbox بتاع طلب الدمج بيشغّله الأول (قبل family.merged).
    await env.DB.prepare(`INSERT INTO events (id, name, payload_json, emitted_by, at, status, updated_at) VALUES ('ev_lc_merge', 'lesson.generationConflict', ?1, 'test', ?2, 'pending', ?2)`)
      .bind(JSON.stringify({ conflictId: 'lc_merge', subscriptionId: s.id, familyId: f.familyId, teacherId: t, status: 'open', openedAt: at0 }), at0).run();
    const tf = (await req('GET', `/families/${g.familyId}`, 'admin')).json.family;
    const sf = (await req('GET', `/families/${f.familyId}`, 'admin')).json.family;
    // handler الدمج بتاع الاشتراكات بيفشل أول مرة (بيتعاد بعدين) ← حدث التضارب (الأقدم) بيشتغل والتضارب لسه على المصدر الممسوح.
    const flaky = Object.create(env.DB) as D1Database;
    flaky.prepare = (sql: string) => {
      if (sql.includes('UPDATE lesson_conflicts SET family_id')) throw new Error('simulated: merge handler not yet run');
      return env.DB.prepare(sql);
    };
    flaky.batch = (st) => env.DB.batch(st);
    const m = await req('POST', `/families/${g.familyId}/merge`, 'admin', { source_family_id: f.familyId, expected_updated_at: tf.updated_at, source_expected_updated_at: sf.updated_at }, { DB: flaky });
    expect(m.status).toBe(200);
    expect(await env.DB.prepare("SELECT family_id FROM lesson_conflicts WHERE id = 'lc_merge'").first()).toEqual({ family_id: f.familyId });
    await runOutbox({ ...env, DB: flaky } as typeof env, frt, new Date());
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict' AND status = 'open' AND subscription_id = ?1", s.id)).toBe(1);
    const retryClock = new Date(Date.now()+6*60_000);
    await runOutbox(env, frt, retryClock);
    await runOutbox(env, frt, retryClock);
    const ev = await env.DB.prepare("SELECT status FROM events WHERE id = 'ev_lc_merge'").first<{ status: string }>();
    expect(ev!.status).toBe('done');
    expect(await env.DB.prepare("SELECT family_id FROM lesson_conflicts WHERE id = 'lc_merge'").first()).toEqual({ family_id: g.familyId });
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict' AND status = 'open' AND subscription_id = ?1", s.id)).toBe(1);
  });
});

describe('M-11 (المراجعة الرابعة): الكارت النهائي اتدمج في نص الـ handler', () => {
  it('دمج بين قراية السلسلة وفحص الكارت ← الحدث بيتعاد (مش بيتخطى) والمهمة بتتعمل على الكارت النهائي الجديد', async () => {
    const t = await teacher();
    const f = await family('+12125551271');
    const g = await family('+12125551272');
    const s = await subscribed(f.childId, t, 30, '19:00');
    const sched = (await env.DB.prepare('SELECT id FROM schedules WHERE subscription_id = ?1 LIMIT 1').bind(s.id).first<{ id: string }>())!.id;
    const at0 = nowIso();
    await env.DB.prepare(`INSERT INTO lesson_conflicts (id, subscription_id, family_id, schedule_id, local_date, teacher_id, starts_at, duration_min, reason_key, status, opened_at, created_at, updated_at)
      VALUES ('lc_race', ?1, ?2, ?3, ?4, ?5, ?6, 30, 'teacher_busy', 'open', ?7, ?7, ?7)`).bind(s.id, f.familyId, sched, addDays(D1, 14), t, at('19:00', addDays(D1, 14)), at0).run();
    await env.DB.prepare(`INSERT INTO events (id, name, payload_json, emitted_by, at, status, updated_at) VALUES ('ev_lc_race', 'lesson.generationConflict', ?1, 'test', ?2, 'pending', ?2)`)
      .bind(JSON.stringify({ conflictId: 'lc_race', subscriptionId: s.id, familyId: f.familyId, teacherId: t, status: 'open', openedAt: at0 }), at0).run();
    // أول قراية لحالة الكارت ← الكارت (f) بيتدمج في g في اللحظة دي (صف وهمي — الدمج نفسه اتختبر في families).
    const racy = Object.create(env.DB) as D1Database;
    let fired = false;
    racy.prepare = (sql: string) => {
      const st = env.DB.prepare(sql);
      if (!fired && sql.startsWith('SELECT merged_into_id, deleted_at, anonymized_at FROM families')) {
        fired = true;
        const first = st.first.bind(st);
        const bind = st.bind.bind(st);
        st.bind = (...a: unknown[]) => {
          const b = bind(...a);
          const bf = b.first.bind(b);
          b.first = (async (...x: unknown[]) => {
            await env.DB.prepare('UPDATE families SET merged_into_id = ?2, deleted_at = ?3, updated_at = ?3 WHERE id = ?1').bind(f.familyId, g.familyId, nowIso()).run();
            return (bf as any)(...x);
          }) as any;
          return b;
        };
        void first;
      }
      return st;
    };
    racy.batch = (st) => env.DB.batch(st);
    await runOutbox({ ...env, DB: racy } as typeof env, frt, new Date());
    expect(fired).toBe(true);
    expect(await env.DB.prepare("SELECT status FROM events WHERE id = 'ev_lc_race'").first()).toEqual({ status: 'failed' });
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict'")).toBe(0);
    await runOutbox(env, frt, new Date(Date.now()+6*60_000));
    expect(await env.DB.prepare("SELECT status FROM events WHERE id = 'ev_lc_race'").first()).toEqual({ status: 'done' });
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'lesson_conflict' AND status = 'open' AND subscription_id = ?1", s.id)).toBe(1);
  });
});

describe('M-12: حساب معلق اتربط بملف تاني', () => {
  it('ملف نشط مربوط بحساب عليه تعليق متشالش ← مش قابل للحجز (اشتراك وتجربة) · رفع التعليق ← قابل', async () => {
    const t1 = await teacher();
    const f = await family('+12125551281');
    let p = (await req('GET', `/teachers/${t1}`, 'admin')).json.teacher;
    expect((await req('POST', `/teachers/${t1}/suspend`, 'admin', { reason_key: 'conduct', note: 'Fake written reason', expected_updated_at: p.updated_at })).status).toBe(200);
    p = (await req('GET', `/teachers/${t1}`, 'admin')).json.teacher;
    expect((await req('PATCH', `/teachers/${t1}`, 'admin', { user_id: null, expected_updated_at: p.updated_at })).status).toBe(200);
    // نفس الحساب (u_teacher) على ملف جديد نشط.
    const t2 = await teacher({ name: 'Fake Teacher Two' });
    expect((await subscribe(f.childId, t2, 30, '19:00')).status).toBe(409);
    expect((await req('POST', '/trials', 'sales', { child_id: f.childId, teacher_id: t2, starts_at: at('21:00'), duration_min: 30 })).status).toBe(409);
    // رفع التعليق: الملف الأول يرجع مربوط بنفس الحساب ويتفعّل (الحساب اتنقل للملف التاني ← نفكه منه الأول).
    let p2 = (await req('GET', `/teachers/${t2}`, 'admin')).json.teacher;
    expect((await req('PATCH', `/teachers/${t2}`, 'admin', { user_id: null, expected_updated_at: p2.updated_at })).status).toBe(200);
    p = (await req('GET', `/teachers/${t1}`, 'admin')).json.teacher;
    expect((await req('PATCH', `/teachers/${t1}`, 'admin', { user_id: 'u_teacher', active: true, expected_updated_at: p.updated_at })).status).toBe(200);
    expect(await n("SELECT COUNT(*) AS n FROM teacher_suspensions WHERE user_id = 'u_teacher' AND lifted_at IS NULL")).toBe(0);
    expect((await subscribe(f.childId, t1, 30, '19:00')).status).toBe(201);
  });
});

describe('M-13: إخفاء الهوية بيسيب ساعات المدرس', () => {
  it('اشتراك نشط على كارت اتخفى ← اتقفل (erased) والحصص الجاية اتشالت والمكان فضي · التقرير: بند erased_hours مش خسارة ولا churn', async () => {
    const t = await teacher({ max_weekly_minutes: 60 });
    const f = await family('+12125551291');
    const g = await family('+12125551292');
    const s = await subscribed(f.childId, t, 30, '19:00'); // ٦٠ دقيقة = الحد كله
    expect((await subscribe(g.childId, t, 30, '19:00')).status).toBe(409);
    const fam = (await req('GET', `/families/${f.familyId}`, 'admin')).json.family;
    expect((await req('POST', `/families/${f.familyId}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: fam.updated_at })).status).toBe(200);
    await flush();
    await flush();
    expect(await subRow(s.id)).toMatchObject({ status: 'stopped', stop_reason_key: 'erased', end_date: TODAY });
    expect(await lessonsOf(s.id)).toEqual([]);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'subscription.stopped' AND payload_json LIKE '%erased%'")).toBe(1);
    // المكان والساعات اتسابوا.
    expect((await subscribe(g.childId, t, 30, '19:00')).status).toBe(201);
    const r = await hoursReport(env.DB, TODAY.slice(0, 7));
    expect(r.erased_hours).toBeGreaterThan(0);
    expect(r.lost_hours).toBe(0);
    expect(r.stopped_by_reason).toEqual([]);
    expect(r.students_stopped).toBe(0);
    expect(r.opening_hours + r.added_hours - r.stopped_hours - r.erased_hours).toBeCloseTo(r.closing_hours, 1); // كل بند متقرّب لوحده
    // الإيقاف اليدوي مبيقبلش مفتاح النظام.
    const gs = (await req('GET', `/subscriptions?child_id=${g.childId}`, 'admin')).json.subscriptions[0];
    expect((await req('POST', `/subscriptions/${gs.id}/stop`, 'coordinator', { stop_reason_key: 'erased', expected_updated_at: gs.updated_at })).status).toBe(400);
  });
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('cron isolates a failed subscription insert, alerts once and advances to the next subscription', async () => {
  const t = await teacher(), a = await family('+12025550191'), b = await family('+12025550192');
  const sa = await subscribed(a.childId, t, 30, '19:00'), sb = await subscribed(b.childId, t, 30, '20:00');
  const [bad, good] = [sa.id as string, sb.id as string].sort(), now = new Date();
  await env.DB.batch([env.DB.prepare('DELETE FROM lessons WHERE subscription_id IN (?1, ?2)').bind(bad, good), env.DB.prepare('UPDATE subscriptions SET lessons_generated_until = NULL WHERE id IN (?1, ?2)').bind(bad, good)]);
  await handleScheduled(CRON_DAILY, env, frt, now);
  const job = (await env.DB.prepare("SELECT id FROM jobs WHERE type='subscriptions.generateLessons' AND status='queued'").first<{id:string}>())!;
  await env.DB.exec(`CREATE TRIGGER test_generation_poison BEFORE INSERT ON lessons WHEN NEW.subscription_id = '${bad}' BEGIN SELECT RAISE(ABORT, 'fake generation failure'); END`);
  try {
    expect(await runJobBatch(env, frt, job.id, now)).toBe('advanced');
    expect(await env.DB.prepare('SELECT cursor,status,progress FROM jobs WHERE id=?1').bind(job.id).first()).toEqual({cursor:bad,status:'running',progress:0});
    expect(await lessonsOf(bad)).toEqual([]); expect(await lessonsOf(good)).toEqual([]);
    expect((await subRow(bad)).lessons_generated_until).toBeNull();
    expect(await n('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1', 'job_item_failed:'+cairoToday(now)+':'+bad)).toBe(1);
    expect(await runJobBatch(env, frt, job.id, new Date(now.getTime()+5*60_000))).toBe('done');
    expect((await lessonsOf(good)).length).toBeGreaterThan(0); expect(await lessonsOf(bad)).toEqual([]);
    expect((await subRow(good)).lessons_generated_until).not.toBeNull();
    expect(await runJobBatch(env, frt, job.id, new Date(now.getTime()+10*60_000))).toBe('skipped');
    expect(await n('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1', 'job_item_failed:'+cairoToday(now)+':'+bad)).toBe(1);
  } finally { await env.DB.exec('DROP TRIGGER IF EXISTS test_generation_poison'); }
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('cron records a real teacher-busy lesson conflict instead of dropping the occurrence', async () => {
  const t = await teacher(), a = await family('+12025550193'), b = await family('+12025550194');
  const target = await subscribed(a.childId, t, 30, '19:00'), blocker = await subscribed(b.childId, t, 30, '17:00'), date = addDays(D1, 7);
  await env.DB.batch([env.DB.prepare('DELETE FROM lessons WHERE subscription_id=?1 AND local_date>=?2').bind(target.id,date), env.DB.prepare('UPDATE subscriptions SET lessons_generated_until=?2 WHERE id=?1').bind(target.id,addDays(date,-1)), env.DB.prepare('UPDATE lessons SET starts_at=?3 WHERE subscription_id=?1 AND local_date=?2').bind(blocker.id,date,at('19:00',date))]);
  await cron(); await flush();
  expect(await env.DB.prepare('SELECT reason_key,status FROM lesson_conflicts WHERE subscription_id=?1 AND local_date=?2').bind(target.id,date).first()).toEqual({reason_key:'teacher_busy',status:'open'});
  expect((await lessonsOf(target.id)).map(l=>l.local_date)).not.toContain(date);
  expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key='lesson_conflict' AND subscription_id=?1",target.id)).toBe(1);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('cron re-reads a late teacher conflict after a rolled-back generation batch', async () => {
  const t=await teacher(), a=await family('+12025550196'), b=await family('+12025550197'), target=await subscribed(a.childId,t,30,'19:00'), date=addDays(D1,7), now=new Date();
  await env.DB.batch([env.DB.prepare('DELETE FROM lessons WHERE subscription_id=?1 AND local_date>=?2').bind(target.id,date), env.DB.prepare('UPDATE subscriptions SET lessons_generated_until=?2 WHERE id=?1').bind(target.id,addDays(date,-1))]);
  await handleScheduled(CRON_DAILY,env,frt,now);
  const job=(await env.DB.prepare("SELECT id FROM jobs WHERE type='subscriptions.generateLessons' AND status='queued'").first<{id:string}>())!;
  const proxy=raceOn('INSERT INTO lessons',()=>rawTrial(b.childId,b.familyId,t,at('19:00',date)));
  expect(await runJobBatch({...env,DB:proxy},frt,job.id,now)).toBe('advanced');
  expect(await env.DB.prepare('SELECT status,reason_key FROM lesson_conflicts WHERE subscription_id=?1 AND local_date=?2').bind(target.id,date).first()).toEqual({status:'open',reason_key:'teacher_busy'});
  expect((await lessonsOf(target.id)).map(l=>l.local_date)).not.toContain(date);
  expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key LIKE 'job_item_failed:%'")).toBe(0);
  expect(await runJobBatch(env,frt,job.id,new Date(now.getTime()+5*60_000))).toBe('done');
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('0062 overlap abort maps through TxImpl to the domain 409 and rolls back', async () => {
  const t = await teacher(), f = await family('+12025550195'), sub = await subscribed(f.childId,t,30,'19:00');
  const first = (await lessonsOf(sub.id))[0]!, tx = new TxImpl({db:env.DB,module:subscriptionsDef,actor:'user:u_admin'});
  const before = await lessonsOf(sub.id);
  tx.run("INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,created_at,updated_at) VALUES ('fake_overlap_0062',?1,?2,?3,?4,30,?5,?5)", [sub.id,f.familyId,t,first.starts_at,nowIso()], {entity:'lessons',entityId:'fake_overlap_0062',action:'create'});
  let error: unknown;
  try { await tx.commit(); } catch (e) { error=e; }
  expect(error).toBeInstanceOf(ApiError); expect(error).toMatchObject({code:'conflict',message:'المدرس مشغول في الموعد ده'});
  expect(API_ERROR_STATUS[(error as ApiError).code]).toBe(409); expect(await lessonsOf(sub.id)).toEqual(before);
});

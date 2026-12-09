// D4 (٩ ديسمبر ٢٠٢٦): كل شرط tx.assert في مسار إنشاء الاشتراك بيرجّع سببه الخاص بدل «البيانات اتغيّرت» العامة،
// واللقطتين (JS اللي بتتحسب في الطلب / SQL اللي بيتفحص وقت الـcommit) من نفس المصدر.
// كل حارس هنا ليه حالتين: حالة بتفشل (بتتأكد من الكود بالظبط) وحالة بتعدّي.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf, zonedToUtc } from '../src/shared/time';
import { createCard, n, req, resetFamilies } from './support/families-harness';
import { expectErrorBody } from './support/reason-body';
import { availabilityOf, availabilitySnapshot, AVAILABILITY_SNAPSHOT_SQL } from '../src/modules/teachers/queries';
import { reservingRows, TEACHER_RESERVING_SNAPSHOT_SQL } from '../src/modules/subscriptions/queries';
import { assertTeacherFree } from '../src/worker/teacher-busy';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');

beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(seedSql()).run();
});

const TODAY = localDate(new Date());
const NOW = new Date().toISOString();
const PKG = 'pkg_m30_w2'; // ٣٠ دقيقة × ٢ في الأسبوع
let seq = 0;
const phone = () => `+1212555${String(1000 + ++seq)}`;
const nextWeekday = (wd: number) => {
  let d = addDays(TODAY, 1);
  while (weekdayOf(d) !== wd) d = addDays(d, 1);
  return d;
};
/** نفس الميعاد اللي التوليد هيحسبه (١٨:٠٠ القاهرة يوم ١). */
const slotAt = (wd: number, time: string) => zonedToUtc(nextWeekday(wd), time, CAIRO_TZ).toISOString();

async function makeTeacher(user: string, max = 600) {
  const r = await req('POST', '/teachers', 'admin', { name: `Fake Teacher ${++seq}`, gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: max, user_id: user });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) {
    const s = await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
    expect(s.status).toBe(201);
  }
  return id;
}

async function makeFamily() {
  const c = await createCard(phone(), { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  expect(ch.status).toBe(201);
  return { familyId: c.family.id as string, childId: (ch.json.children as any[])[0].id as string };
}

/** اشتراك ميعادين في الأسبوع (الباقة m30_w2): ١٦:٠٠ أو ١٨:٠٠ القاهرة. */
const body = (childId: string, teacherId: string, time = '18:00', over: Record<string, unknown> = {}) => ({
  child_id: childId, teacher_id: teacherId, package_id: PKG, currency: 'USD', tz: CAIRO_TZ,
  schedules: [{ weekday: 1, start_local: time }, { weekday: 3, start_local: time }], ...over,
});

async function createSub(teacherId: string, childId: string, time = '16:00') {
  const r = await req('POST', '/subscriptions', 'coordinator', body(childId, teacherId, time));
  if (r.status !== 201) throw new Error(`setup subscribe ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.subscription.id as string;
}

/**
 * سباق حقيقي: التغيير بيتعمل **قبل الـcommit** بالظبط — الـbatch اللي فيه شروط الـcommit (tx_guards) هو اللي
 * بيتعترض. كده الحارس هو اللي بيشوف التغيير، مش الفحص المسبق في JS (اللي بيقرا قبل كده).
 */
function raceAtCommit(change: () => Promise<unknown>) {
  const real = env.DB;
  const proxy = Object.create(real) as D1Database;
  let raced = false;
  const sqlOf = new WeakMap<object, string>();
  proxy.prepare = ((sql: string) => {
    const st = real.prepare(sql) as D1PreparedStatement & { bind: (...a: unknown[]) => D1PreparedStatement };
    const bind = st.bind.bind(st);
    sqlOf.set(st, sql);
    st.bind = (...args: unknown[]) => {
      const bound = bind(...args);
      sqlOf.set(bound as object, sql);
      return bound;
    };
    return st;
  }) as D1Database['prepare'];
  proxy.batch = (async (stmts: D1PreparedStatement[]) => {
    const commit = stmts.some((st) => /^\s*INSERT\s+INTO\s+tx_guards\b/i.test(sqlOf.get(st as object) ?? ''));
    if (commit && !raced) {
      raced = true;
      await change();
    }
    return real.batch(stmts);
  }) as D1Database['batch'];
  return proxy;
}

async function attempt(teacherId: string, childId: string, proxy?: D1Database, time = '18:00') {
  return req('POST', '/subscriptions', 'coordinator', body(childId, teacherId, time), proxy ? { DB: proxy } : undefined);
}

/** الحالة اللي بتفشل: التغيير بيوقع قبل الـcommit، والرد لازم يحمل سبب الشرط بالظبط ومفيش أي كتابة. */
async function expectGuard(change: (w: World) => Promise<unknown>, code: string) {
  const w = await world();
  const before = await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'subscriptions' AND action = 'create'");
  const r = await attempt(w.teacherId, w.childId, raceAtCommit(() => change(w)));
  expect(r.status).toBe(409);
  expectErrorBody(r.json, 'conflict', undefined, code);
  // مفيش أي كتابة من الطلب نفسه: سطر الـaudit بيتكتب في نفس الـbatch، والسباق بيكتب صفوفه لوحده من غير audit.
  expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'subscriptions' AND action = 'create'")).toBe(before);
  return w;
}

interface World {
  teacherId: string;
  teacher2Id: string;
  childId: string;
  familyId: string;
  otherFamilyId: string;
  otherChildId: string;
  /** اشتراك قديم على المدرس ١ (١٦:٠٠) — مصدر صفوف للسباقات اللي بتضيف حصص/جداول. */
  subA: string;
  /** اشتراك قديم للطفل ١ على المدرس ٢ (١٦:٠٠) — مصدر حصص الطفل. */
  subC: string;
}

/** عالم واحد كامل لكل حالة: مدرسين، أسرتين، طفلين، اشتراك على كل مدرس. */
async function world(): Promise<World> {
  const teacherId = await makeTeacher('u_teacher');
  const teacher2Id = await makeTeacher('u_teacher2');
  const a = await makeFamily();
  const b = await makeFamily();
  const subA = await createSub(teacherId, a.childId, '16:00');
  const subC = await createSub(teacher2Id, b.childId, '16:00');
  return { teacherId, teacher2Id, childId: b.childId, familyId: b.familyId, otherFamilyId: a.familyId, otherChildId: a.childId, subA, subC };
}

const insertSubRow = (id: string, teacherId: string, childId: string, familyId: string) =>
  env.DB.prepare(
    `INSERT INTO subscriptions (id, child_id, family_id, teacher_id, package_id, agreed_amount, currency, status, start_date, end_date, schedule_tz, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 100, 'USD', 'active', ?6, NULL, ?7, ?8, ?8)`,
  ).bind(id, childId, familyId, teacherId, PKG, TODAY, CAIRO_TZ, NOW).run();

const insertLesson = (id: string, subId: string, familyId: string, teacherId: string, startsAt: string, status: string) =>
  env.DB.prepare(
    `INSERT INTO lessons (id, subscription_id, family_id, teacher_id, starts_at, duration_min, status, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 30, ?6, ?7, ?7)`,
  ).bind(id, subId, familyId, teacherId, startsAt, status, NOW).run();

const insertTrial = (id: string, childId: string, familyId: string, teacherId: string, startsAt: string, status: string) =>
  env.DB.prepare(
    `INSERT INTO trials (id, family_id, child_id, teacher_id, starts_at, duration_min, status, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 30, ?6, ?7, ?7)`,
  ).bind(id, familyId, childId, teacherId, startsAt, status, NOW).run();

describe('D4 — كل حارس بيرجّع سببه', () => {
  it('السعر اتغيّر بعد الفحص ← price_not_current', async () => {
    await expectGuard(async () => {
      await env.DB.prepare("UPDATE price_list SET amount = amount + 100 WHERE package_id = ?1 AND currency = 'USD'").bind(PKG).run();
    }, 'price_not_current');
  });

  it('الأسرة اتدمجت في نفس اللحظة ← family_not_canonical', async () => {
    await expectGuard(async (w) => {
      await env.DB.prepare('UPDATE families SET merged_into_id = ?1, deleted_at = ?3 WHERE id = ?2').bind(w.otherFamilyId, w.familyId, NOW).run();
    }, 'family_not_canonical');
  });

  it('الطفل اتنقل لأسرة تانية ← child_not_in_family', async () => {
    await expectGuard(async (w) => {
      await env.DB.prepare('UPDATE children SET family_id = ?1 WHERE id = ?2').bind(w.otherFamilyId, w.childId).run();
    }, 'child_not_in_family');
  });

  it('الأسرة اتعلمت «غير مؤهلة» ← family_disqualified', async () => {
    await expectGuard(async (w) => {
      // سطر الانتقال بيتسلسل على آخر سطر في السلسلة (حارس core_stage_history_no_replace بيمنع سطرين بنفس prev_id).
      await env.DB.prepare(
        `INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, reason_key, at, actor, created_at, updated_at, prev_id)
         VALUES ('fake_disq', ?1, 'new_conversation', 'disqualified', 'other', ?2, 'user:u_admin', ?2, ?2,
                 (SELECT id FROM stage_history WHERE family_id = ?1 AND deleted_at IS NULL AND prev_id IS NULL LIMIT 1))`,
      ).bind(w.familyId, NOW).run();
    }, 'family_disqualified');
  });

  it('المدرس اتعطّل في نفس اللحظة ← teacher_not_bookable', async () => {
    await expectGuard(async (w) => {
      await env.DB.prepare('UPDATE teachers SET active = 0 WHERE id = ?1').bind(w.teacherId).run();
    }, 'teacher_not_bookable');
  });

  it('إتاحة المدرس اتغيّرت ← teacher_availability_changed', async () => {
    await expectGuard(async (w) => {
      await env.DB.prepare("UPDATE teacher_availability SET updated_at = '2030-01-01T00:00:00.000Z' WHERE teacher_id = ?1").bind(w.teacherId).run();
    }, 'teacher_availability_changed');
  });

  it('اشتراك حاجز جديد لنفس المدرس ← teacher_reservations_changed', async () => {
    await expectGuard(async (w) => {
      await insertSubRow('fake_reserving_teacher', w.teacherId, w.otherChildId, w.otherFamilyId);
    }, 'teacher_reservations_changed');
  });

  it('اشتراك حاجز جديد لنفس الطفل ← child_reservations_changed', async () => {
    await expectGuard(async (w) => {
      await insertSubRow('fake_reserving_child', w.teacher2Id, w.childId, w.familyId);
    }, 'child_reservations_changed');
  });

  it('تجربة جديدة للمدرس في نفس اللحظة ← teacher_trials_changed', async () => {
    await expectGuard(async (w) => {
      await insertTrial('fake_trial_teacher', w.otherChildId, w.otherFamilyId, w.teacherId, slotAt(1, '18:00'), 'booked');
    }, 'teacher_trials_changed');
  });

  it('حصة جديدة للمدرس في نفس اللحظة ← teacher_lessons_changed', async () => {
    await expectGuard(async (w) => {
      await insertLesson('fake_lesson_teacher', w.subA, w.otherFamilyId, w.teacherId, addDays(TODAY, 400) + 'T18:00:00.000Z', 'scheduled');
    }, 'teacher_lessons_changed');
  });

  it('تجربة جديدة للطفل في نفس اللحظة ← child_trials_changed', async () => {
    await expectGuard(async (w) => {
      await insertTrial('fake_trial_child', w.childId, w.familyId, w.teacher2Id, slotAt(1, '18:00'), 'booked');
    }, 'child_trials_changed');
  });

  it('حصة جديدة للطفل في نفس اللحظة ← child_lessons_changed', async () => {
    await expectGuard(async (w) => {
      await insertLesson('fake_lesson_child', w.subC, w.familyId, w.teacher2Id, addDays(TODAY, 400) + 'T18:00:00.000Z', 'scheduled');
    }, 'child_lessons_changed');
  });

  it('جدول جديد على اشتراك المدرس غيّر الساعات المحجوزة ← teacher_capacity_changed', async () => {
    await expectGuard(async (w) => {
      await env.DB.prepare(
        `INSERT INTO schedules (id, subscription_id, weekday, start_local, tz, created_at, created_by, updated_at)
         VALUES ('fake_schedule', ?1, 5, '20:00', ?2, ?3, 'user:u_admin', ?3)`,
      ).bind(w.subA, CAIRO_TZ, NOW).run();
    }, 'teacher_capacity_changed');
  });

  it('حد ساعات المدرس اتغيّر ← teacher_capacity_limit_changed', async () => {
    await expectGuard(async (w) => {
      await env.DB.prepare('UPDATE teachers SET max_weekly_minutes = 900 WHERE id = ?1').bind(w.teacherId).run();
    }, 'teacher_capacity_limit_changed');
  });

  // التعارضات: الصف الجديد بيشغل الميعاد بس **مش** في لقطة «الجاي» (حالة مش scheduled/booked)
  // ← شرط اللقطة بيعدّي وشرط «مشغول وقت الـcommit» هو اللي بيرفض.
  it('حصة «متعلقة» (held) على نفس الميعاد ← teacher_lesson_clash', async () => {
    await expectGuard(async (w) => {
      await insertLesson('fake_held_teacher', w.subA, w.otherFamilyId, w.teacherId, slotAt(1, '18:00'), 'held');
    }, 'teacher_lesson_clash');
  });

  it('تجربة «حضرت» (attended) على نفس الميعاد ← teacher_trial_clash', async () => {
    await expectGuard(async (w) => {
      await insertTrial('fake_attended_teacher', w.otherChildId, w.otherFamilyId, w.teacherId, slotAt(1, '18:00'), 'attended');
    }, 'teacher_trial_clash');
  });

  it('حصة «متعلقة» على نفس ميعاد الطفل ← child_lesson_clash', async () => {
    await expectGuard(async (w) => {
      await insertLesson('fake_held_child', w.subC, w.familyId, w.teacher2Id, slotAt(1, '18:00'), 'held');
    }, 'child_lesson_clash');
  });

  it('تجربة «حضرت» على نفس ميعاد الطفل ← child_trial_clash', async () => {
    await expectGuard(async (w) => {
      await insertTrial('fake_attended_child', w.childId, w.familyId, w.teacher2Id, slotAt(1, '18:00'), 'attended');
    }, 'child_trial_clash');
  });

  // ٩ ديسمبر ٢٠٢٦: «المدرس مشغول» بقى له كوده (teacher_slot_taken) في الفحص اللي قبل الكتابة،
  // بدل ما ياخد كود «المدرس مش متاح» (teacher_unavailable) اللي بيقول للموظف يراجع إتاحة المدرس وهي سليمة.
  // الرسالة دي عامة من التريجر؛ لو ظهر مصدر تاني بيبعتها لازم يتفرّق بكود تاني.
  // الموضع التاني لنفس الكود (tx.ts:329) بيتقري من رسالة تريجر عامة، وده دين معماري مسجّل عند الأب مش هيتصلح في الباتش ده.
  it('المدرس مشغول بحصة قايمة ← teacher_slot_taken (فحص قبل الكتابة)', async () => {
    const w = await world();
    const at = slotAt(1, '18:00');
    await insertLesson('fake_busy_teacher', w.subA, w.otherFamilyId, w.teacherId, at, 'held');
    const start = new Date(at);
    const tx = { assert: () => {} } as unknown as Parameters<typeof assertTeacherFree>[1];
    await expect(assertTeacherFree(env.DB, tx, w.teacherId, start, new Date(start.getTime() + 30 * 60000)))
      .rejects.toMatchObject({ code: 'conflict', reasonCode: 'teacher_slot_taken' });
  });

  it('من غير أي سباق: نفس الطلب بينجح (الحارس مش بيرفض بياناته)', async () => {
    const w = await world();
    const r = await attempt(w.teacherId, w.childId);
    expect(r.status).toBe(201);
  });
});

describe('D4 — اللقطتين من نفس المصدر', () => {
  it('اشتراك حاجز من غير صف جدول حيّ مبيوقفش إنشاء اشتراك جديد لنفس المدرس', async () => {
    const teacherId = await makeTeacher('u_teacher');
    const a = await makeFamily();
    const subA = await createSub(teacherId, a.childId, '16:00');
    // صف الجدول الحيّ بيتشال (زي 01M970ZQDDD0000000000000QA على الستيدج): قبل الإصلاح الـJS كان بيبني لقطته
    // من INNER JOIN مع schedules فالصف كان بيغيب من لقطة الـJS ويفضل في لقطة الـSQL ← رفض دايم لكل محاولة.
    await env.DB.prepare('UPDATE schedules SET deleted_at = ?1 WHERE subscription_id = ?2').bind(NOW, subA).run();
    expect(await n("SELECT COUNT(*) AS n FROM schedules WHERE subscription_id = ?1 AND deleted_at IS NULL", subA)).toBe(0);

    const b = await makeFamily();
    const r = await attempt(teacherId, b.childId);
    expect(r.status).toBe(201);
  });

  it('تغيير حقيقي في اشتراك المدرس لسه بيترصد (اللقطة مش اتشالت)', async () => {
    const w = await world();
    const r = await attempt(w.teacherId, w.childId, raceAtCommit(async () => {
      await env.DB.prepare('UPDATE subscriptions SET updated_at = ?1 WHERE id = ?2').bind('2030-01-01T00:00:00.000Z', w.subA).run();
    }));
    expect(r.status).toBe(409);
    expectErrorBody(r.json, 'conflict', undefined, 'teacher_reservations_changed');
  });

  it('نص لقطة الإتاحة اللي بيبنيه الكود = نفس اللي شرط الـcommit بيحسبه', async () => {
    const teacherId = await makeTeacher('u_teacher');
    const rows = await availabilityOf(env.DB, teacherId);
    expect(rows.length).toBe(7);
    const hit = await env.DB.prepare(AVAILABILITY_SNAPSHOT_SQL).bind(teacherId, availabilitySnapshot(rows)).first();
    expect(hit).not.toBeNull();
  });

  it('نص لقطة الاشتراكات الحاجزة = نفس اللي شرط الـcommit بيحسبه، ومع اشتراك بلا جدول حيّ كمان', async () => {
    const teacherId = await makeTeacher('u_teacher');
    const a = await makeFamily();
    const subA = await createSub(teacherId, a.childId, '16:00');
    await env.DB.prepare('UPDATE schedules SET deleted_at = ?1 WHERE subscription_id = ?2').bind(NOW, subA).run();
    const { snapshot } = await reservingRows(env.DB, { teacherId });
    const hit = await env.DB.prepare(TEACHER_RESERVING_SNAPSHOT_SQL).bind(teacherId, snapshot).first();
    expect(hit).not.toBeNull();
    expect(snapshot).toContain(subA);
  });
});

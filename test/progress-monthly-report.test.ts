// تقرير التقدم الشهري (٩ ديسمبر ٢٠٢٦): ملخص الشهر — تغطية + توزيع تقييمات + حضور من الsnapshot + قايمة الناقص.
// القاعدة اللي أحمد بيفرضها وده التست بتاعها: الأرقام بتقفل — مجموع التوزيع = عدد المعتمد = مقام المتوسط،
// والمجموع الكلي بيرجع للمطالبين (معتمد + مسودة + مفيش = مطالبين). والشهر الفاضي متوسّطه null مش صفر.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => { await resetFamilies(); await env.DB.prepare(seedSql()).run(); });
const TODAY = localDate(new Date()), MONTH = TODAY.slice(0, 7), D2 = addDays(TODAY, 3);

let seq = 0;
async function teacher(userId = 'u_teacher') {
  const r = await req('POST', '/teachers', 'admin', { name: `Fake Teacher ${userId}`, gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 900, user_id: userId });
  if (r.status !== 201) throw new Error('teacher ' + r.status + JSON.stringify(r.json));
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '14:00', end_local: '23:00' });
  return id;
}
async function familySub(phone: string, t: string) {
  const hour = 14 + (seq++ % 7); // ساعة مختلفة لكل اشتراك — نفس المدرس ونفس الساعة = تعارض جدول
  const c = await createCard(phone, { timezone: 'America/New_York' });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  const childId = (ch.json.children as any[])[0].id as string;
  const s = await req('POST', '/subscriptions', 'coordinator', { child_id: childId, teacher_id: t, package_id: 'pkg_m30_w2', currency: 'USD', tz: CAIRO_TZ, schedules: [{ weekday: weekdayOf(TODAY), start_local: `${hour}:00` }, { weekday: weekdayOf(D2), start_local: `${hour + 1}:00` }] });
  if (s.status !== 201) throw new Error('subscribe ' + s.status + JSON.stringify(s.json));
  return { familyId: c.family.id as string, childId, subId: s.json.subscription.id as string, teacherId: t };
}
const liveRow = (subId: string) => env.DB.prepare('SELECT * FROM progress_reports WHERE subscription_id = ?1 AND superseded_by_id IS NULL AND deleted_at IS NULL').bind(subId).first<any>();
const monthly = (role: 'owner' | 'admin' | 'teacher', month = MONTH) =>
  req('GET', `/progress-reports/monthly?month=${month}`, role).then((r) => ({ status: r.status, body: r.json as any }));

/** تقرير معتمد: كتابة + اعتماد من أدمن (مش الكاتب). */
async function approvedReport(f: { subId: string }, rating: number, month = MONTH, writeAs: 'teacher' | 'admin' = 'teacher', approveAs: 'admin' | 'owner' = 'admin') {
  const body = { subscription_id: f.subId, month, rating, support_points: 'نقاط', next_month_plan: 'خطة' };
  const created = await req('POST', '/progress-reports', writeAs, body);
  expect(created.status).toBe(201);
  const row = await liveRow(f.subId);
  expect((await req('POST', `/progress-reports/${row.id}/approve`, approveAs, { expected_updated_at: row.updated_at })).status).toBe(200);
  return row.id as string;
}

describe('تقرير التقدم الشهري — ملخص الشهر', () => {
  it('الأرقام بتقفل: مجموع التوزيع = عدد المعتمد = مقام المتوسط، ومعتمد+مسودة+مفيش = مطالبين', async () => {
    const t = await teacher();
    const a = await familySub('+12125551301', t), b = await familySub('+12125551302', t), c = await familySub('+12125551303', t);
    await approvedReport(a, 4);
    await approvedReport(b, 5);
    expect((await req('POST', '/progress-reports', 'teacher', { subscription_id: c.subId, month: MONTH, rating: 1 })).status).toBe(201);

    const { status, body } = await monthly('admin');
    expect(status).toBe(200);
    const sum = body.rating.distribution.reduce((s: number, d: any) => s + d.count, 0);
    expect(sum).toBe(body.coverage.approved);       // مجموع التوزيع = عدد المعتمد
    expect(body.rating.total).toBe(body.coverage.approved); // مقام المتوسط = عدد المعتمد
    expect(body.coverage.approved + body.coverage.draft + body.coverage.missing).toBe(body.coverage.required);
    expect(body.coverage).toMatchObject({ required: 3, written: 3, approved: 2, draft: 1, missing: 0 });
    expect(body.rating.average).toBe(4.5);           // (4+5)/2 — المسودة اللي تقييمها ١ ما دخلتش
    expect(body.rating.distribution.map((d: any) => [d.rating, d.count])).toEqual([[5, 1], [4, 1], [3, 0], [2, 0], [1, 0]]);
    expect(body.empty).toBe(false);
  });

  it('شهر من غير تقرير معتمد: المتوسط null مش صفر، والتوزيع أصفار', async () => {
    const t = await teacher();
    const a = await familySub('+12125551311', t), b = await familySub('+12125551312', t);
    expect((await req('POST', '/progress-reports', 'teacher', { subscription_id: a.subId, month: MONTH, rating: 3 })).status).toBe(201);

    const { body } = await monthly('admin');
    expect(body.coverage).toMatchObject({ required: 2, written: 1, approved: 0, draft: 1, missing: 1 });
    expect(body.rating.total).toBe(0);
    expect(body.rating.average).toBeNull();
    expect(body.rating.distribution.every((d: any) => d.count === 0)).toBe(true);
    expect(body.empty).toBe(true);
    // والقايمة الناقصة بتفرّق الاتنين: مسودة مسؤولها المشرف، ومفيش مسؤولها المدرس
    expect(body.missing.items.map((i: any) => i.state).sort()).toEqual(['draft', 'missing']);
    expect(body.missing.items.find((i: any) => i.state === 'draft').owner).toBe('supervisor');
    expect(body.missing.items.find((i: any) => i.state === 'missing').owner).toBe('teacher');
    void b;
  });

  it('الحضور من الsnapshot وقت الكتابة، وعدد التقارير اللي اتاخد منها مذكور', async () => {
    const t = await teacher();
    const a = await familySub('+12125551321', t);
    const at = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO lessons (id, subscription_id, family_id, teacher_id, starts_at, duration_min, status, changed_by_party, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'held', NULL, ?5, ?5)`,
    ).bind('lsn_snap1', a.subId, a.familyId, a.teacherId, at, 60).run();
    await approvedReport(a, 4);

    const { body } = await monthly('admin');
    expect(body.attendance).toMatchObject({ held: 1, minutes: 60, from_reports: 1 });
  });

  it('المدرس بيشوف نطاقه بس', async () => {
    const t = await teacher('u_teacher');
    const a = await familySub('+12125551331', t);
    const other = await teacher('u_teacher2');
    const b = await familySub('+12125551332', other);
    await approvedReport(a, 5);
    await approvedReport(b, 2, MONTH, 'admin', 'owner'); // مدرس تاني: الكتابة بالأدمن عشان نطاق المدرس مقفول على طلابه

    const mine = await monthly('teacher');
    expect(mine.body.coverage.required).toBe(1);
    expect(mine.body.coverage.approved).toBe(1);
    expect(mine.body.rating.average).toBe(5); // تقييم المدرس التاني مش داخل
    const all = await monthly('admin');
    expect(all.body.coverage.required).toBe(2);
  });

  it('شهر مستقبلي: future = true ومفيش تأخير', async () => {
    const t = await teacher();
    await familySub('+12125551341', t);
    const next = new Date(Date.parse(`${MONTH}-01T00:00:00Z`));
    next.setUTCMonth(next.getUTCMonth() + 1);
    const future = next.toISOString().slice(0, 7);
    const { body } = await monthly('admin', future);
    expect(body.future).toBe(true);
    expect(body.missing.items.every((i: any) => i.days_late === 0)).toBe(true);
  });

  it('الشهر المصحح بيتحسب مرة واحدة: النسخة المقفولة ما بتتعدش', async () => {
    const t = await teacher();
    const a = await familySub('+12125551351', t);
    const v1 = await approvedReport(a, 4);
    const corrected = await req('POST', `/progress-reports/${v1}/correct`, 'teacher', { correction_reason: 'التقييم اتكتب غلط' });
    expect(corrected.status).toBe(200);

    const { body } = await monthly('admin');
    expect(body.coverage.written).toBe(1);   // مش 2
    expect(body.coverage.approved).toBe(0);  // النسخة الحية مسودة
    expect(body.coverage.draft).toBe(1);
    expect(body.rating.total).toBe(0);       // التقييم القديم مش محسوب
    expect(body.missing.items).toHaveLength(1);
    expect(body.missing.items[0].state).toBe('draft');
  });

  it('التأخير محسوب من يوم الإدخال في الإعدادات، والمطالبين على الشهر اللي فات', async () => {
    const t = await teacher();
    const a = await familySub('+12125551361', t);
    const prev = new Date(Date.parse(`${MONTH}-01T00:00:00Z`));
    prev.setUTCMonth(prev.getUTCMonth() - 1);
    const prevMonth = prev.toISOString().slice(0, 7);
    // اشتراك بدأ الشهر اللي فات عشان يبقى مطلوب فيه
    await env.DB.prepare('UPDATE subscriptions SET start_date = ?2 WHERE id = ?1').bind(a.subId, `${prevMonth}-01`).run();

    const { body } = await monthly('admin', prevMonth);
    expect(body.coverage.required).toBe(1);
    expect(body.missing.items).toHaveLength(1);
    expect(body.missing.items[0]).toMatchObject({ state: 'missing', owner: 'teacher' });
    expect(body.due_date).toBe(`${prevMonth}-${String(body.fill_day).padStart(2, '0')}`);
    expect(body.missing.items[0].days_late).toBeGreaterThan(0);
  });

  it('طفل باشتراكين في نفس الشهر: مطالبين ٢ والناقص صفين — والصفين بيتعرضوا بنفس الاسم', async () => {
    // الاشتراك هو وحدة التقرير، مش الطفل. طفل عنده اشتراكين نشطين في نفس الشهر محتاج تقريرين،
    // فالقايمة بتطلع صفين — والصفين متطابقين في كل اللي الشاشة بتعرضه (طفل + أسرة + مدرس + حالة).
    // التست ده بيثبّت السلوك ده عشان ما يتغيرش بالغلط، وبيثبت إن الأرقام بتقفل معاه.
    const t = await teacher();
    const c = await createCard('+12125551371', { timezone: 'America/New_York' });
    const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
    const childId = (ch.json.children as any[])[0].id as string;
    const subIds: string[] = [];
    // الباقة أسبوعين (lessons_per_week = 2) فكل اشتراك محتاج مدخلين جدول — بساعات مختلفة عشان مفيش تعارض مع نفس المدرس.
    // باقة مختلفة للاشتراك التاني — عشان العمود اللي بيفرّق يبان في التست مش بس في الكود.
    for (const [hours, pkg] of [[[14, 15], 'pkg_m30_w2'], [[18, 19], 'pkg_m45_w2']] as [[number, number], string][]) {
      const s = await req('POST', '/subscriptions', 'coordinator', { child_id: childId, teacher_id: t, package_id: pkg, currency: 'USD', tz: CAIRO_TZ, schedules: [{ weekday: weekdayOf(TODAY), start_local: `${hours[0]}:00` }, { weekday: weekdayOf(D2), start_local: `${hours[1]}:00` }] });
      expect(s.status).toBe(201);
      subIds.push(s.json.subscription.id as string);
    }

    const { body } = await monthly('admin');
    expect(body.coverage.required).toBe(2);
    expect(body.coverage.written).toBe(0);
    expect(body.coverage.missing).toBe(2);
    expect(body.missing.count).toBe(body.coverage.missing); // العدد اللي في العنوان = العدد اللي في القايمة
    expect(body.missing.items).toHaveLength(2);
    expect(body.missing.items.map((r: any) => r.subscription_id).sort()).toEqual([...subIds].sort());
    const shown = (r: any) => [r.child_name, r.family_name, r.teacher_name, r.state, r.owner];
    expect(shown(body.missing.items[0])).toEqual(shown(body.missing.items[1])); // الطفل والمدرس والحالة متطابقين
    // ...واللي بيفرّقهم الباقة وتاريخ البداية — نفس العمودين اللي الشاشة بتعرضهم
    expect(body.missing.items.map((r: any) => r.package_key).sort()).toEqual(['m30_w2', 'm45_w2']);
    expect(body.missing.items.map((r: any) => r.lesson_minutes).sort((a: number, b: number) => a - b)).toEqual([30, 45]);
    expect(body.missing.items.every((r: any) => typeof r.start_date === 'string' && r.start_date.length === 10)).toBe(true);

    // ونفس الاتنين لازم يخرجوا من قايمة «محتاجين تقرير» بنفس اللي بيفرّقهم — مش من الشاشة بس.
    const pend = await req('GET', '/progress-reports/pending', 'admin');
    const pendRows = (pend.json.items as any[]).filter((r) => r.child_id === childId);
    expect(pendRows).toHaveLength(2);
    expect(pendRows.map((r) => r.lesson_minutes).sort((a: number, b: number) => a - b)).toEqual([30, 45]);
    expect(pendRows.every((r) => typeof r.start_date === 'string' && r.start_date.length === 10)).toBe(true);

    // تقرير واحد معتمد من الاتنين: مطالبين لسه ٢، والناقص ينزل لواحد، والمطابقة تفضل قايمة
    const first = { subId: subIds[0] as string };
    await approvedReport(first, 5);
    const after = (await monthly('admin')).body;
    expect(after.coverage.required).toBe(2);
    expect(after.coverage.written).toBe(1);
    expect(after.coverage.approved).toBe(1);
    expect(after.coverage.missing).toBe(1);
    expect(after.missing.count).toBe(after.coverage.missing);
    expect(after.missing.items.map((r: any) => r.subscription_id)).toEqual([subIds[1]]);
  });
});

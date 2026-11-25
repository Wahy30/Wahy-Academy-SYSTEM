// مهمة ٥ — teachers: معايير التمام (TASKS.md) + الصلاحيات + audit + optimistic + tx.assert. بيانات وهمية بس.
// التوقيت الصيفي ٢٠٢٦: أمريكا من الحد ٨ مارس لحد الحد ١ نوفمبر · مصر من الجمعة ٢٤ أبريل لحد آخر الخميس ٢٩ أكتوبر.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../src/shared/time';
import { createCard, n, req, resetFamilies } from './support/families-harness';
import { loginFull, seedUser, send } from './support/auth-harness';

beforeEach(resetFamilies);

const NY = 'America/New_York';
const LA = 'America/Los_Angeles';

async function teacher(over: Record<string, unknown> = {}) {
  const r = await req('POST', '/teachers', 'admin', {
    name: 'Fake Teacher', gender: 'male', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, ...over,
  });
  if (r.status !== 201) throw new Error(`create teacher ${r.status} ${JSON.stringify(r.json)}`);
  return r.json as { teacher: { id: string; updated_at: string; user_id: string | null }; availability: any[] };
}
const slot = (id: string, b: Record<string, unknown>, role: any = 'admin') => req('POST', `/teachers/${id}/availability`, role, b);
/** ٨ مساءً القاهرة كل يوم في الأسبوع. */
async function eightPmCairoDaily(over: Record<string, unknown> = {}) {
  const t = await teacher(over);
  for (let wd = 0; wd < 7; wd++) expect((await slot(t.teacher.id, { weekday: wd, start_local: '20:00', end_local: '21:00' })).status).toBe(201);
  return t.teacher.id;
}
const occ = (id: string, from: string, days: number, tz: string, role: any = 'admin') =>
  req('GET', `/teachers/${id}/availability?from=${from}&days=${days}&client_tz=${encodeURIComponent(tz)}`, role);

describe('معيار التمام: إتاحة ٨ مساءً القاهرة لعميل في نيويورك ولوس أنجلوس، أسبوع قبل وبعد كل تغيير توقيت', () => {
  // [أول يوم في الأسبوع، وقت نيويورك لكل يوم من السبعة] — لوس أنجلوس دايمًا ٣ ساعات ورا نيويورك في الأيام دي.
  const WEEKS: [string, string, string[]][] = [
    ['أمريكا صيفي (٨ مارس) — أسبوع قبل', '2026-03-01', Array(7).fill('13:00')],
    ['أمريكا صيفي (٨ مارس) — أسبوع بعد', '2026-03-08', Array(7).fill('14:00')],
    ['مصر صيفي (٢٤ أبريل) — أسبوع قبل', '2026-04-17', Array(7).fill('14:00')],
    ['مصر صيفي (٢٤ أبريل) — أسبوع بعد', '2026-04-24', Array(7).fill('13:00')],
    ['مصر شتوي (٢٩ أكتوبر) — أسبوع قبل', '2026-10-23', Array(7).fill('13:00')],
    ['مصر شتوي (٢٩ أكتوبر) — أسبوع بعد (وفيه رجوع أمريكا ١ نوفمبر)', '2026-10-30', ['14:00', '14:00', '13:00', '13:00', '13:00', '13:00', '13:00']],
    ['أمريكا شتوي (١ نوفمبر) — أسبوع قبل (وفيه رجوع مصر)', '2026-10-25', ['13:00', '13:00', '13:00', '13:00', '13:00', '14:00', '14:00']],
    ['أمريكا شتوي (١ نوفمبر) — أسبوع بعد', '2026-11-01', Array(7).fill('13:00')],
  ];
  const minus3h = (t: string) => `${String(Number(t.slice(0, 2)) - 3).padStart(2, '0')}${t.slice(2)}`;

  it.each(WEEKS)('%s', async (_label, from, nyTimes) => {
    const id = await eightPmCairoDaily();
    for (const [tz, times] of [[NY, nyTimes], [LA, nyTimes.map(minus3h)]] as const) {
      const r = await occ(id, from, 7, tz);
      expect(r.status).toBe(200);
      const o = r.json.occurrences as any[];
      expect(o).toHaveLength(7);
      o.forEach((x, i) => {
        const date = addDays(from, i);
        expect(x.cairo).toMatchObject({ date, start: '20:00', end: '21:00' });
        expect(x.client).toMatchObject({ tz, date, start: times[i], end: `${String(Number(times[i]!.slice(0, 2)) + 1).padStart(2, '0')}:00` });
        expect(Date.parse(x.ends_at) - Date.parse(x.starts_at)).toBe(60 * 60_000);
      });
    }
  });

  it('أمثلة صريحة باللحظة UTC (الأسبوع اللي قبل والأسبوع اللي بعد كل تغيير)', async () => {
    const id = await eightPmCairoDaily();
    const one = async (d: string, tz: string) => (await occ(id, d, 1, tz)).json.occurrences[0];
    expect(await one('2026-03-02', NY)).toMatchObject({ starts_at: '2026-03-02T18:00:00.000Z', client: { start: '13:00' } });
    expect(await one('2026-03-09', LA)).toMatchObject({ starts_at: '2026-03-09T18:00:00.000Z', client: { start: '11:00' } });
    expect(await one('2026-04-20', NY)).toMatchObject({ starts_at: '2026-04-20T18:00:00.000Z', client: { start: '14:00' } });
    expect(await one('2026-04-27', LA)).toMatchObject({ starts_at: '2026-04-27T17:00:00.000Z', client: { start: '10:00' } });
    expect(await one('2026-10-26', NY)).toMatchObject({ starts_at: '2026-10-26T17:00:00.000Z', client: { start: '13:00' } });
    expect(await one('2026-11-02', LA)).toMatchObject({ starts_at: '2026-11-02T18:00:00.000Z', client: { start: '10:00' } });
  });

  it('الإتاحة بتتخزن وقت محلي + منطقة IANA (مش UTC)، والافتراضي Africa/Cairo', async () => {
    const id = await eightPmCairoDaily();
    const rows = (await env.DB.prepare('SELECT DISTINCT start_local, end_local, tz FROM teacher_availability WHERE teacher_id = ?1').bind(id).all()).results;
    expect(rows).toEqual([{ start_local: '20:00', end_local: '21:00', tz: 'Africa/Cairo' }]);
  });

  it('فترة بعد نص الليل في القاهرة بتظهر في اليوم اللي قبله عند العميل', async () => {
    const t = await teacher();
    await slot(t.teacher.id, { weekday: 1, start_local: '02:00', end_local: '03:00' }); // الاتنين ٢ الفجر القاهرة
    const o = (await occ(t.teacher.id, '2026-01-05', 1, NY)).json.occurrences[0];
    expect(o.cairo).toMatchObject({ date: '2026-01-05', weekday: 1, start: '02:00' });
    expect(o.client).toMatchObject({ date: '2026-01-04', weekday: 0, start: '19:00', end: '20:00' });
  });

  it('فترة لآخر اليوم (24:00) وفترة في فجوة الصيفي بيتعرضوا صح', async () => {
    const t = await teacher();
    await slot(t.teacher.id, { weekday: 4, start_local: '22:00', end_local: '24:00' });
    await slot(t.teacher.id, { weekday: 5, start_local: '00:00', end_local: '02:00' }); // الجمعة ٢٤ أبريل: ٠٠:٠٠ مش موجودة
    const o = (await occ(t.teacher.id, '2026-04-23', 2, NY)).json.occurrences;
    // نص الليل نفسه مش موجود يوم ٢٤ أبريل: الساعة بتقلب من ٢٣:٥٩ لـ ٠١:٠٠ ← النهاية بتتعرض ٠١:٠٠ (المدة ساعتين صح).
    expect(o[0].cairo).toMatchObject({ date: '2026-04-23', start: '22:00', end: '01:00', end_date: '2026-04-24' });
    expect(Date.parse(o[0].ends_at) - Date.parse(o[0].starts_at)).toBe(2 * 60 * 60_000);
    // الساعة اتنطت: الفترة الفعلية ٠١:٠٠–٠٢:٠٠ (ساعة مش ساعتين)، وبتبدأ لحظة ما الأولى بتخلص.
    expect(o[1]).toMatchObject({ starts_at: o[0].ends_at, cairo: { start: '01:00', end: '02:00' } });
    expect(Date.parse(o[1].ends_at) - Date.parse(o[1].starts_at)).toBe(60 * 60_000);
  });
});

describe('معيار التمام: المدرس بيدخل يشوف بياناته بس', () => {
  async function twoTeachers() {
    const a = await teacher({ name: 'Fake Teacher A', user_id: 'u_teacher' });
    const b = await teacher({ name: 'Fake Teacher B', user_id: 'u_teacher2', gender: 'female' });
    await slot(a.teacher.id, { weekday: 1, start_local: '20:00', end_local: '21:00' });
    await slot(b.teacher.id, { weekday: 1, start_local: '20:00', end_local: '21:00' });
    await req('POST', `/teachers/${a.teacher.id}/rates`, 'admin', { rate_per_hour: 1, currency: 'EGP', effective_from: '2026-01-01' }); // قيمة وهمية
    await req('POST', `/teachers/${b.teacher.id}/rates`, 'admin', { rate_per_hour: 2, currency: 'EGP', effective_from: '2026-01-01' });
    return { a: a.teacher.id, b: b.teacher.id };
  }

  it('القائمة والملف والإتاحة والأجر: ملفه بس، والتاني not_found (مش forbidden)', async () => {
    const { a, b } = await twoTeachers();
    const list = await req('GET', '/teachers', 'teacher');
    expect(list.status).toBe(200);
    expect(list.json.teachers.map((t: any) => t.id)).toEqual([a]);
    expect((await req('GET', '/teachers/me', 'teacher')).json.teacher.id).toBe(a);
    expect((await req('GET', `/teachers/${a}`, 'teacher')).status).toBe(200);
    expect((await req('GET', `/teachers/${a}/availability?from=2026-01-05&days=1`, 'teacher')).json.occurrences).toHaveLength(1);
    expect((await req('GET', `/teachers/${a}/rates`, 'teacher')).json.rates).toMatchObject([{ rate_per_hour: 1 }]);
    for (const path of [`/teachers/${b}`, `/teachers/${b}/availability?from=2026-01-05&days=1`, `/teachers/${b}/rates`]) {
      expect((await req('GET', path, 'teacher')).status).toBe(404);
    }
  });

  it('المدرس ميقدرش يكتب: ملف ولا إتاحة ولا أجر (ولا لنفسه)', async () => {
    const { a } = await twoTeachers();
    const before = await n('SELECT COUNT(*) AS n FROM teacher_availability');
    expect((await req('POST', '/teachers', 'teacher', { name: 'Fake', gender: 'male', max_weekly_minutes: 60 })).status).toBe(403);
    expect((await req('PATCH', `/teachers/${a}`, 'teacher', { name: 'Fake X', expected_updated_at: 'x' })).status).toBe(403);
    expect((await slot(a, { weekday: 2, start_local: '20:00', end_local: '21:00' }, 'teacher')).status).toBe(403);
    expect((await req('POST', `/teachers/${a}/rates`, 'teacher', { rate_per_hour: 9, currency: 'EGP', effective_from: '2026-02-01' })).status).toBe(403);
    expect(await n('SELECT COUNT(*) AS n FROM teacher_availability')).toBe(before);
  });

  it('دخول حقيقي (كوكي): مدرس مربوط بيشوف ملفه بس · مدرس من غير ملف مبيشوفش حاجة', async () => {
    const { b } = await twoTeachers();
    const linked = await seedUser('teacher');
    const unlinked = await seedUser('teacher');
    const mine = await teacher({ name: 'Fake Teacher C', user_id: linked.id });
    const cookie = await loginFull(linked);
    const me = await send('GET', '/teachers/me', { cookie });
    expect(me.status).toBe(200);
    expect(me.json.teacher.id).toBe(mine.teacher.id);
    expect((await send('GET', '/teachers', { cookie })).json.teachers.map((t: any) => t.id)).toEqual([mine.teacher.id]);
    expect((await send('GET', `/teachers/${b}`, { cookie })).status).toBe(404);
    const other = await loginFull(unlinked);
    expect((await send('GET', '/teachers/me', { cookie: other })).status).toBe(404);
    expect((await send('GET', '/teachers', { cookie: other })).json.teachers).toEqual([]);
  });
});

describe('الصلاحيات (CLAUDE.md §١١)', () => {
  it('الإدارة تكتب · المبيعات والتنسيق قراءة · التسويق ممنوع · الأجور للإدارة والمدرس لنفسه بس', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    expect((await req('GET', '/teachers', 'marketing')).status).toBe(403);
    for (const role of ['sales', 'coordinator'] as const) {
      expect((await req('GET', `/teachers/${id}`, role)).status).toBe(200);
      expect((await slot(id, { weekday: 3, start_local: '10:00', end_local: '11:00' }, role)).status).toBe(403);
      expect((await req('GET', `/teachers/${id}/rates`, role)).status).toBe(403);
    }
    expect((await req('POST', `/teachers/${id}/rates`, 'owner', { rate_per_hour: 1, currency: 'USD', effective_from: '2026-01-01' })).status).toBe(201);
    expect((await req('GET', `/teachers/${id}/rates`, 'admin')).json.rates).toHaveLength(1);
  });

  it('family_id بدل client_tz: منطقة الكارت بصلاحية families.read للشخص نفسه', async () => {
    const id = await eightPmCairoDaily({ user_id: 'u_teacher' });
    const mine = await createCard('+12125550901', { assignee_id: 'u_sales' });
    const notMine = await createCard('+13105550902', { assignee_id: 'u_sales2' });
    const r = await req('GET', `/teachers/${id}/availability?from=2026-03-02&days=1&family_id=${mine.family.id}`, 'sales');
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ client_tz: NY, occurrences: [{ client: { tz: NY, start: '13:00' } }] });
    expect((await req('GET', `/teachers/${id}/availability?from=2026-03-02&days=1&family_id=${notMine.family.id}`, 'sales')).status).toBe(404);
    // كارت لوس أنجلوس للإدارة
    expect((await req('GET', `/teachers/${id}/availability?from=2026-03-02&days=1&family_id=${notMine.family.id}`, 'admin')).json.client_tz).toBe(LA);
    // المدرس مالوش families.read
    expect((await req('GET', `/teachers/${id}/availability?from=2026-03-02&days=1&family_id=${mine.family.id}`, 'teacher')).status).toBe(403);
  });
});

describe('الملف: الربط بحساب، optimistic، audit', () => {
  it('الربط لازم بحساب مدرس نشط، وحساب واحد لملف واحد، وفك الربط بـ null', async () => {
    expect((await req('POST', '/teachers', 'admin', { name: 'Fake', gender: 'male', max_weekly_minutes: 60, user_id: 'u_sales' })).status).toBe(400);
    const a = await teacher({ user_id: 'u_teacher' });
    expect((await req('POST', '/teachers', 'admin', { name: 'Fake 2', gender: 'male', max_weekly_minutes: 60, user_id: 'u_teacher' })).status).toBe(409);
    const un = await req('PATCH', `/teachers/${a.teacher.id}`, 'admin', { user_id: null, expected_updated_at: a.teacher.updated_at });
    expect(un.status).toBe(200);
    expect(un.json.teacher.user_id).toBeNull();
    expect((await teacher({ user_id: 'u_teacher' })).teacher.user_id).toBe('u_teacher');
  });

  it('الحساب اتقفل بين القراية والـ commit ← tx.assert بيرفض الـ batch كله (409)', async () => {
    const real = env.DB;
    const proxy = Object.create(real) as D1Database;
    proxy.prepare = real.prepare.bind(real);
    proxy.batch = async (stmts) => {
      await real.prepare("UPDATE users SET active = 0 WHERE id = 'u_teacher'").run();
      return real.batch(stmts);
    };
    const r = await req('POST', '/teachers', 'admin', { name: 'Fake', gender: 'male', max_weekly_minutes: 60, user_id: 'u_teacher' }, { DB: proxy });
    expect(r.status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM teachers')).toBe(0);
  });

  it('تعديل بنسخة قديمة ← 409 ومفيش تغيير · كل كتابة عليها audit · المفاتيح بس من الكود', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    const ok = await req('PATCH', `/teachers/${id}`, 'admin', { subjects: ['arabic', 'tajweed'], expected_updated_at: t.teacher.updated_at });
    expect(ok.status).toBe(200);
    expect(ok.json.teacher.subjects).toEqual(['tajweed', 'arabic']); // بترتيب الكود
    expect((await req('PATCH', `/teachers/${id}`, 'admin', { name: 'Fake Late', expected_updated_at: t.teacher.updated_at })).status).toBe(409);
    expect((await req('PATCH', `/teachers/${id}`, 'admin', { subjects: ['التجويد'], expected_updated_at: ok.json.teacher.updated_at })).status).toBe(400);
    expect((await env.DB.prepare('SELECT name FROM teachers WHERE id = ?1').bind(id).first<{ name: string }>())!.name).toBe('Fake Teacher');
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'teachers' AND entity_id = ?1", id)).toBe(2); // create + update
  });

  it('max_weekly_minutes إجباري ورقم صحيح، والمنطقة لازم IANA', async () => {
    expect((await req('POST', '/teachers', 'admin', { name: 'Fake', gender: 'male' })).status).toBe(400);
    expect((await req('POST', '/teachers', 'admin', { name: 'Fake', gender: 'male', max_weekly_minutes: 1.5 })).status).toBe(400);
    const t = await teacher();
    expect((await slot(t.teacher.id, { weekday: 1, start_local: '20:00', end_local: '21:00', tz: 'Cairo' })).status).toBe(400);
    expect((await slot(t.teacher.id, { weekday: 1, start_local: '21:00', end_local: '20:00' })).status).toBe(400);
    expect((await slot(t.teacher.id, { weekday: 7, start_local: '20:00', end_local: '21:00' })).status).toBe(400);
  });
});

describe('الإتاحة: التداخل والتعديل والحذف', () => {
  it('فترة متداخلة لنفس اليوم ← 409 · فترة لازقة مسموحة', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    expect((await slot(id, { weekday: 1, start_local: '20:00', end_local: '21:00' })).status).toBe(201);
    expect((await slot(id, { weekday: 1, start_local: '20:30', end_local: '22:00' })).status).toBe(409);
    expect((await slot(id, { weekday: 1, start_local: '21:00', end_local: '22:00' })).status).toBe(201);
    expect((await slot(id, { weekday: 2, start_local: '20:30', end_local: '22:00' })).status).toBe(201);
  });

  it('طلبين متداخلين في نفس اللحظة ← tx.assert بيرفض التاني (409) ومفيش تكرار', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    const real = env.DB;
    const proxy = Object.create(real) as D1Database;
    proxy.prepare = real.prepare.bind(real);
    proxy.batch = async (stmts) => {
      const at = new Date().toISOString();
      await real.prepare(`INSERT INTO teacher_availability (id, teacher_id, weekday, start_local, end_local, tz, created_at, updated_at)
        VALUES ('slot_race', ?1, 1, '20:00', '21:00', 'Africa/Cairo', ?2, ?2)`).bind(id, at).run();
      return real.batch(stmts);
    };
    const r = await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: 1, start_local: '20:30', end_local: '21:30' }, { DB: proxy });
    expect(r.status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM teacher_availability WHERE teacher_id = ?1', id)).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'teacher_availability' AND after_json LIKE '%21:30%'")).toBe(0);
  });

  it('تعديل وحذف بنسخة حالية · نسخة قديمة ← 409', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    const s1 = (await slot(id, { weekday: 1, start_local: '20:00', end_local: '21:00' })).json.availability[0];
    const up = await req('PATCH', `/teachers/${id}/availability/${s1.id}`, 'admin', { end_local: '22:00', expected_updated_at: s1.updated_at });
    expect(up.status).toBe(200);
    expect(up.json.availability[0]).toMatchObject({ start_local: '20:00', end_local: '22:00' });
    expect((await req('DELETE', `/teachers/${id}/availability/${s1.id}`, 'admin', { expected_updated_at: s1.updated_at })).status).toBe(409);
    const del = await req('DELETE', `/teachers/${id}/availability/${s1.id}`, 'admin', { expected_updated_at: up.json.availability[0].updated_at });
    expect(del.status).toBe(200);
    expect(del.json.availability).toEqual([]);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'teacher_availability' AND entity_id = ?1", s1.id)).toBe(3);
  });

  it('مدرس مش نشط ← مفيش مواعيد معروضة', async () => {
    const t = await teacher({ active: false });
    await slot(t.teacher.id, { weekday: 1, start_local: '20:00', end_local: '21:00' });
    const r = await occ(t.teacher.id, '2026-01-05', 1, NY);
    expect(r.json).toMatchObject({ active: false, occurrences: [] });
  });
});

describe('الأجور: القيمة من الإدارة بس (TODO §١٤ س١٠ — مفيش أرقام في الكود)', () => {
  it('سعر جديد = سطر جديد · نفس التاريخ والعملة ← 409 · لازم integer', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    expect(await n('SELECT COUNT(*) AS n FROM teacher_rates')).toBe(0); // مفيش seed لأي أجر
    const r1 = { rate_per_hour: 1, currency: 'EGP', effective_from: '2026-01-01' }; // قيمة وهمية للتيست
    expect((await req('POST', `/teachers/${id}/rates`, 'admin', r1)).status).toBe(201);
    expect((await req('POST', `/teachers/${id}/rates`, 'admin', r1)).status).toBe(409);
    expect((await req('POST', `/teachers/${id}/rates`, 'admin', { ...r1, rate_per_hour: 1.5, effective_from: '2026-02-01' })).status).toBe(400);
    const r = await req('POST', `/teachers/${id}/rates`, 'admin', { ...r1, rate_per_hour: 2, effective_from: '2026-02-01' });
    expect(r.json.rates.map((x: any) => x.effective_from)).toEqual(['2026-02-01', '2026-01-01']);
  });
});

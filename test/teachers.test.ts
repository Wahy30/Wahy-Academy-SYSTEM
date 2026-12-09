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

  it('فترة لآخر اليوم (24:00) + فترة في فجوة الصيفي بيتعرضوا موعد واحد متصل بالمدة الحقيقية', async () => {
    const t = await teacher();
    await slot(t.teacher.id, { weekday: 4, start_local: '22:00', end_local: '24:00' });
    await slot(t.teacher.id, { weekday: 5, start_local: '00:00', end_local: '02:00' }); // الجمعة ٢٤ أبريل: ٠٠:٠٠–٠١:٠٠ مش موجودة
    const o = (await occ(t.teacher.id, '2026-04-23', 2, NY)).json.occurrences;
    // الساعة بتقلب من ٢٣:٥٩ (+2) لـ ٠١:٠٠ (+3): ٢٢:٠٠ الخميس ← ٠٢:٠٠ الجمعة = ٣ ساعات حقيقية مش ٤، والفترتين لازقين ← موعد واحد.
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ starts_at: '2026-04-23T20:00:00.000Z', ends_at: '2026-04-23T23:00:00.000Z' });
    expect(o[0].slot_ids).toHaveLength(2);
    expect(o[0].cairo).toMatchObject({ date: '2026-04-23', start: '22:00', end: '02:00', end_date: '2026-04-24' });
  });

  it('وقت متكرر (الشتوي) على فترة فعلية: ٢٣:٠٠–٢٤:٠٠ القاهرة يوم ٢٩ أكتوبر = ساعتين حقيقيتين', async () => {
    // الساعة ٢٣:٠٠–٢٤:٠٠ بتتعاد مرتين (+3 وبعدين +2): البداية أول مرة (٢٠:٠٠Z) والنهاية نص الليل بعد الرجوع (٢٢:٠٠Z).
    // مقصود (اتفاق المراجعة): المدة الحقيقية ساعتين لأن الساعة بتتكرر فعلًا — مبنقصهاش لساعة.
    const t = await teacher();
    await slot(t.teacher.id, { weekday: 4, start_local: '23:00', end_local: '24:00' });
    const o = (await occ(t.teacher.id, '2026-10-29', 1, NY)).json.occurrences[0];
    expect(o).toMatchObject({ starts_at: '2026-10-29T20:00:00.000Z', ends_at: '2026-10-29T22:00:00.000Z' });
    expect(o.cairo).toMatchObject({ start: '23:00', end: '24:00' });
    expect(o.client).toMatchObject({ start: '16:00', end: '18:00' });
  });

  it('وقت متكرر في نيويورك (١ نوفمبر ٠١:٠٠–٠٢:٠٠) = ساعتين حقيقيتين، والبداية بـ EDT', async () => {
    const t = await teacher();
    await slot(t.teacher.id, { weekday: 0, start_local: '01:00', end_local: '02:00', tz: NY });
    const o = (await occ(t.teacher.id, '2026-11-01', 1, LA)).json.occurrences[0];
    expect(o).toMatchObject({ starts_at: '2026-11-01T05:00:00.000Z', ends_at: '2026-11-01T07:00:00.000Z' });
    expect(o.teacher).toMatchObject({ tz: NY, start: '01:00', end: '02:00' });
    expect(o.cairo).toMatchObject({ start: '07:00', end: '09:00' });
  });

  it('فجوة الصيفي في نيويورك (٨ مارس): ٠٢:١٥–٠٢:٤٥ و٠٣:١٥–٠٣:٤٥ بيطلعوا نفس اللحظة ← موعد واحد مش اتنين', async () => {
    const t = await teacher();
    await slot(t.teacher.id, { weekday: 0, start_local: '02:15', end_local: '02:45', tz: NY });
    await slot(t.teacher.id, { weekday: 0, start_local: '03:15', end_local: '03:45', tz: NY });
    const o = (await occ(t.teacher.id, '2026-03-08', 1, NY)).json.occurrences;
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ starts_at: '2026-03-08T07:15:00.000Z', ends_at: '2026-03-08T07:45:00.000Z', client: { start: '03:15', end: '03:45' } });
    expect(o[0].slot_ids).toHaveLength(2);
  });

  it('فترة عابرة لنص الليل (end < start) بتتسجل سطرين atomic وتتعرض موعد واحد', async () => {
    const t = await teacher();
    const r = await slot(t.teacher.id, { weekday: 6, start_local: '22:00', end_local: '02:00' });
    expect(r.status).toBe(201);
    // 0208: التخزين لسه صفين (تصميم مقصود)، والـAPI بقى بيرجّع **فترة واحدة** بسطر واحد.
    const raw = await env.DB.prepare('SELECT weekday, start_local, end_local, span_id FROM teacher_availability ORDER BY weekday').all<any>();
    expect(raw.results.map((a: any) => [a.weekday, a.start_local, a.end_local])).toEqual([[0, '00:00', '02:00'], [6, '22:00', '24:00']]);
    expect(raw.results[0].span_id).toBeTruthy();
    expect(raw.results[0].span_id).toBe(raw.results[1].span_id);
    expect(r.json.availability.map((a: any) => [a.weekday, a.start_local, a.end_local])).toEqual([[6, '22:00', '02:00']]);
    expect(r.json.availability[0]).toMatchObject({ overnight: true, broken: false });
    expect(r.json.availability[0].ids).toHaveLength(2);
    const o = (await occ(t.teacher.id, '2026-01-03', 2, NY)).json.occurrences;
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ cairo: { date: '2026-01-03', start: '22:00', end: '02:00', end_date: '2026-01-04' } });
    expect(Date.parse(o[0].ends_at) - Date.parse(o[0].starts_at)).toBe(4 * 60 * 60_000);
    // الجزء التاني متداخل مع فترة موجودة ← ولا سطر بيتكتب
    await slot(t.teacher.id, { weekday: 2, start_local: '01:00', end_local: '03:00' });
    const before = await n('SELECT COUNT(*) AS n FROM teacher_availability');
    expect((await slot(t.teacher.id, { weekday: 1, start_local: '23:00', end_local: '01:30' })).status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM teacher_availability')).toBe(before);
    expect((await slot(t.teacher.id, { weekday: 1, start_local: '20:00', end_local: '20:00' })).status).toBe(400);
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

  it('المدرس بيعدّل إتاحته هو بس · مش إتاحة مدرس تاني (404) · ولا ملفه ولا أجره (403)', async () => {
    const { a, b } = await twoTeachers();
    const add = await slot(a, { weekday: 2, start_local: '20:00', end_local: '21:00' }, 'teacher');
    expect(add.status).toBe(201);
    const mine = add.json.availability.find((x: any) => x.weekday === 2);
    const up = await req('PATCH', `/teachers/${a}/availability/${mine.id}`, 'teacher', { end_local: '22:00', expected_updated_at: mine.updated_at });
    expect(up.status).toBe(200);
    const upd = up.json.availability.find((x: any) => x.id === mine.id);
    expect((await req('DELETE', `/teachers/${a}/availability/${mine.id}`, 'teacher', { expected_updated_at: upd.updated_at })).status).toBe(200);
    // مدرس تاني
    const bSlot = (await req('GET', `/teachers/${b}`, 'admin')).json.availability[0];
    const countB = await n('SELECT COUNT(*) AS n FROM teacher_availability WHERE teacher_id = ?1 AND deleted_at IS NULL', b);
    expect((await slot(b, { weekday: 3, start_local: '20:00', end_local: '21:00' }, 'teacher')).status).toBe(404);
    expect((await req('PATCH', `/teachers/${b}/availability/${bSlot.id}`, 'teacher', { end_local: '23:00', expected_updated_at: bSlot.updated_at })).status).toBe(404);
    expect((await req('DELETE', `/teachers/${b}/availability/${bSlot.id}`, 'teacher', { expected_updated_at: bSlot.updated_at })).status).toBe(404);
    // فترة مدرس تاني على مسار ملفه هو ← not_found برضه
    expect((await req('DELETE', `/teachers/${a}/availability/${bSlot.id}`, 'teacher', { expected_updated_at: bSlot.updated_at })).status).toBe(404);
    expect(await n('SELECT COUNT(*) AS n FROM teacher_availability WHERE teacher_id = ?1 AND deleted_at IS NULL', b)).toBe(countB);
    // الملف والأجر
    expect((await req('POST', '/teachers', 'teacher', { name: 'Fake', gender: 'male', max_weekly_minutes: 60 })).status).toBe(403);
    expect((await req('PATCH', `/teachers/${a}`, 'teacher', { name: 'Fake X', expected_updated_at: 'x' })).status).toBe(403);
    expect((await req('POST', `/teachers/${a}/rates`, 'teacher', { rate_per_hour: 9, currency: 'EGP', effective_from: '2026-02-01' })).status).toBe(403);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'teacher_availability' AND actor = 'user:u_teacher'")).toBe(3);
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
  it('الإدارة تكتب كله · التنسيق يعدّل الإتاحة بس · المبيعات قراءة · التسويق ممنوع · الأجور للإدارة والمدرس لنفسه', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    expect((await req('GET', '/teachers', 'marketing')).status).toBe(403);
    // التنسيق: الإتاحة آه — الملف والأجر لأ
    const c = await slot(id, { weekday: 3, start_local: '10:00', end_local: '11:00' }, 'coordinator');
    expect(c.status).toBe(201);
    const cs = c.json.availability[0];
    expect((await req('PATCH', `/teachers/${id}/availability/${cs.id}`, 'coordinator', { end_local: '12:00', expected_updated_at: cs.updated_at })).status).toBe(200);
    expect((await req('PATCH', `/teachers/${id}`, 'coordinator', { name: 'Fake X', expected_updated_at: t.teacher.updated_at })).status).toBe(403);
    expect((await req('POST', '/teachers', 'coordinator', { name: 'Fake', gender: 'male', max_weekly_minutes: 60 })).status).toBe(403);
    expect((await req('POST', `/teachers/${id}/rates`, 'coordinator', { rate_per_hour: 1, currency: 'USD', effective_from: '2026-01-01' })).status).toBe(403);
    // المبيعات: قراءة بس
    expect((await req('GET', `/teachers/${id}`, 'sales')).status).toBe(200);
    expect((await slot(id, { weekday: 4, start_local: '10:00', end_local: '11:00' }, 'sales')).status).toBe(403);
    expect((await req('PATCH', `/teachers/${id}`, 'sales', { name: 'Fake X', expected_updated_at: t.teacher.updated_at })).status).toBe(403);
    for (const role of ['sales', 'coordinator'] as const) expect((await req('GET', `/teachers/${id}/rates`, role)).status).toBe(403);
    expect((await req('POST', `/teachers/${id}/rates`, 'owner', { rate_per_hour: 1, currency: 'USD', effective_from: '2026-01-01' })).status).toBe(201);
    expect((await req('GET', `/teachers/${id}/rates`, 'admin')).json.rates).toHaveLength(1);
  });

  it('رد الملف مفيهوش أي حقل أجر لأي دور (الأجر route لوحده بـ payroll.read)', async () => {
    const t = await teacher({ user_id: 'u_teacher' });
    await req('POST', `/teachers/${t.teacher.id}/rates`, 'admin', { rate_per_hour: 1, currency: 'EGP', effective_from: '2026-01-01' });
    for (const role of ['owner', 'admin', 'sales', 'coordinator', 'teacher'] as const) {
      for (const path of ['/teachers', `/teachers/${t.teacher.id}`]) {
        const body = JSON.stringify((await req('GET', path, role)).json);
        expect(body).not.toMatch(/rate|currency|effective_from/);
      }
    }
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
    expect((await teacher({ user_id: 'u_teacher', confirm_duplicate:true })).teacher.user_id).toBe('u_teacher');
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
    expect((await slot(t.teacher.id, { weekday: 1, start_local: '21:00', end_local: '21:00' })).status).toBe(400);
    expect((await slot(t.teacher.id, { weekday: 1, start_local: '24:00', end_local: '01:00' })).status).toBe(400);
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

  it('منطقة واحدة لكل مدرس: alias بيتحول للاسم القانوني · منطقة تانية ← 409 · تغييرها بعد حذف الفترات', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    const a = await slot(id, { weekday: 1, start_local: '20:00', end_local: '21:00', tz: 'Egypt' });
    expect(a.status).toBe(201);
    expect(a.json.availability[0].tz).toBe('Africa/Cairo');
    // UTC 18:00–19:00 بيتداخل مع ٢٠:٠٠ القاهرة شتاءً ← ممنوع بمنطقة تانية أصلًا
    expect((await slot(id, { weekday: 1, start_local: '18:00', end_local: '19:00', tz: 'UTC' })).status).toBe(409);
    const s0 = a.json.availability[0];
    expect((await req('PATCH', `/teachers/${id}/availability/${s0.id}`, 'admin', { tz: NY, expected_updated_at: s0.updated_at })).status).toBe(200); // الفترة الوحيدة
    const after = (await req('GET', `/teachers/${id}`, 'admin')).json.availability;
    expect(after[0].tz).toBe(NY);
    expect((await slot(id, { weekday: 2, start_local: '20:00', end_local: '21:00' })).status).toBe(409); // الافتراضي القاهرة ≠ نيويورك
  });

  it('حد ١٠٠ فترة نشطة لكل مدرس (حد الـ CPU)', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    const at = new Date().toISOString();
    await env.DB.batch(Array.from({ length: 99 }, (_, i) => env.DB.prepare(
      `INSERT INTO teacher_availability (id, teacher_id, weekday, start_local, end_local, tz, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'Africa/Cairo', ?6, ?6)`,
    ).bind(`slot_fx_${i}`, id, i % 7, `${String(Math.floor(i / 7)).padStart(2, '0')}:00`, `${String(Math.floor(i / 7)).padStart(2, '0')}:30`, at)));
    expect((await slot(id, { weekday: 0, start_local: '22:00', end_local: '02:00' })).status).toBe(409); // سطرين ← ١٠١
    expect((await slot(id, { weekday: 0, start_local: '22:00', end_local: '23:00' })).status).toBe(201); // ١٠٠
    expect((await slot(id, { weekday: 1, start_local: '22:00', end_local: '23:00' })).status).toBe(409);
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

  // QA 7 ديسمبر 2026: DELETE من غير body (ومن غير content-type) كان بيرجع «invalid JSON or UTF-8» —
  // الحذف بقى يعدّي، والجسم اللي فيه غلط حقيقي بيرجع رسالة بتقول الغلط.
  it('حذف فترة من غير body يعدّي · جسم غلط ← رسالة صريحة', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    const a = (await slot(id, { weekday: 2, start_local: '20:00', end_local: '21:00' })).json.availability[0];
    const del = await req('DELETE', `/teachers/${id}/availability/${a.id}`, 'admin');
    expect(del.status, JSON.stringify(del.json)).toBe(200);
    expect(del.json.availability).toEqual([]);
    const b = (await slot(id, { weekday: 3, start_local: '20:00', end_local: '21:00' })).json.availability[0];
    const bad = await req('DELETE', `/teachers/${id}/availability/${b.id}`, 'admin', { expected_updated_at: 123 });
    expect(bad.status).toBe(400);
    expect(bad.json.error.reason).toBe('expected_updated_at_required');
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
    expect((await req('POST', `/teachers/${id}/rates`, 'admin', { ...r1, rate_per_hour: 100_000_001, effective_from: '2026-03-01' })).status).toBe(400);
    expect((await req('POST', `/teachers/${id}/rates`, 'admin', { ...r1, effective_from: '2026-02-30' })).status).toBe(400);
    const r = await req('POST', `/teachers/${id}/rates`, 'admin', { ...r1, rate_per_hour: 2, effective_from: '2026-02-01' });
    expect(r.json.rates.map((x: any) => x.effective_from)).toEqual(['2026-02-01', '2026-01-01']);
  });
});

describe('قيود الـ DB (migration 0013)', () => {
  it('أرقام لازم integer وتاريخ الأجر لازم تقويمي صحيح — حتى لو حد كتب من برّا الـ service', async () => {
    const t = await teacher();
    const at = new Date().toISOString();
    const ins = (weekday: unknown) => env.DB.prepare(
      `INSERT INTO teacher_availability (id, teacher_id, weekday, start_local, end_local, tz, created_at, updated_at) VALUES ('slot_ck', ?1, ?2, '10:00', '11:00', 'Africa/Cairo', ?3, ?3)`,
    ).bind(t.teacher.id, weekday, at).run();
    await expect(ins(1.5)).rejects.toThrow(/CHECK/);
    const rate = (amount: unknown, from: string) => env.DB.prepare(
      `INSERT INTO teacher_rates (id, teacher_id, rate_per_hour, currency, effective_from, created_at, updated_at) VALUES ('rate_ck', ?1, ?2, 'EGP', ?3, ?4, ?4)`,
    ).bind(t.teacher.id, amount, from, at).run();
    await expect(rate(1.5, '2026-01-01')).rejects.toThrow(/CHECK/);
    await expect(rate(1, '2026-02-30')).rejects.toThrow(/CHECK/);
    await expect(rate(1, '2026-1-01')).rejects.toThrow(/CHECK/);
  });
});

describe('مراجعة 8445efc: ملكية المدرس وقت الـ commit + ملف متعطل + يوم كامل', () => {
  const raceDb = (before: string) => {
    const real = env.DB;
    const proxy = Object.create(real) as D1Database;
    proxy.prepare = real.prepare.bind(real);
    proxy.batch = async (stmts) => {
      await real.prepare(before).run();
      return real.batch(stmts);
    };
    return proxy;
  };

  it('الإدارة فكت ربط الحساب (أو ربطته بحساب تاني) بين الشيك والـ commit ← كتابة المدرس القديم بتترفض كلها (409)', async () => {
    const t = await teacher({ user_id: 'u_teacher' });
    const id = t.teacher.id;
    for (const sql of [`UPDATE teachers SET user_id = 'u_teacher2' WHERE id = '${id}'`, `UPDATE teachers SET user_id = NULL WHERE id = '${id}'`]) {
      const r = await req('POST', `/teachers/${id}/availability`, 'teacher', { weekday: 1, start_local: '20:00', end_local: '21:00' }, { DB: raceDb(sql) });
      expect(r.status).toBe(409);
      await env.DB.prepare(`UPDATE teachers SET user_id = 'u_teacher' WHERE id = ?1`).bind(id).run();
    }
    expect(await n('SELECT COUNT(*) AS n FROM teacher_availability WHERE teacher_id = ?1', id)).toBe(0);
    // التعديل والحذف كمان
    const s0 = (await slot(id, { weekday: 1, start_local: '20:00', end_local: '21:00' })).json.availability[0];
    const relink = `UPDATE teachers SET user_id = 'u_teacher2' WHERE id = '${id}'`;
    expect((await req('PATCH', `/teachers/${id}/availability/${s0.id}`, 'teacher', { end_local: '22:00', expected_updated_at: s0.updated_at }, { DB: raceDb(relink) })).status).toBe(409);
    await env.DB.prepare(`UPDATE teachers SET user_id = 'u_teacher' WHERE id = ?1`).bind(id).run();
    expect((await req('DELETE', `/teachers/${id}/availability/${s0.id}`, 'teacher', { expected_updated_at: s0.updated_at }, { DB: raceDb(relink) })).status).toBe(409);
    expect(await env.DB.prepare('SELECT end_local, deleted_at FROM teacher_availability WHERE id = ?1').bind(s0.id).first()).toEqual({ end_local: '21:00', deleted_at: null });
  });

  it('ملف متعطل: المدرس ميقدرش يكتب إتاحته (403، ولو اتعطل في نص الطلب 409) · الإدارة والتنسيق يقدروا', async () => {
    const t = await teacher({ user_id: 'u_teacher' });
    const id = t.teacher.id;
    const r = await req('POST', `/teachers/${id}/availability`, 'teacher', { weekday: 1, start_local: '20:00', end_local: '21:00' },
      { DB: raceDb(`UPDATE teachers SET active = 0 WHERE id = '${id}'`) });
    expect(r.status).toBe(409);
    expect((await slot(id, { weekday: 1, start_local: '20:00', end_local: '21:00' }, 'teacher')).status).toBe(403);
    expect((await slot(id, { weekday: 1, start_local: '20:00', end_local: '21:00' }, 'coordinator')).status).toBe(201);
    expect((await slot(id, { weekday: 2, start_local: '20:00', end_local: '21:00' }, 'admin')).status).toBe(201);
    // المدرس لسه بيشوف ملفه (قراءة) — بس مفيش مواعيد معروضة لملف متعطل
    expect((await req('GET', `/teachers/${id}/availability?from=2026-01-05&days=7`, 'teacher')).json).toMatchObject({ active: false, occurrences: [] });
  });

  it('يوم كامل لازم صريح 00:00–24:00 · 00:00–00:00 مرفوض · 22:00–00:00 = لحد 24:00', async () => {
    const t = await teacher();
    const id = t.teacher.id;
    expect((await slot(id, { weekday: 1, start_local: '00:00', end_local: '00:00' })).status).toBe(400);
    const full = await slot(id, { weekday: 1, start_local: '00:00', end_local: '24:00' });
    expect(full.status).toBe(201);
    const late = await slot(id, { weekday: 2, start_local: '22:00', end_local: '00:00' });
    expect(late.status).toBe(201);
    expect(late.json.availability.map((a: any) => [a.weekday, a.start_local, a.end_local])).toEqual([[1, '00:00', '24:00'], [2, '22:00', '24:00']]);
  });
});

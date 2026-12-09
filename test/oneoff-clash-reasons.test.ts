// ٩ ديسمبر ٢٠٢٦ (D4): teacher_trial_or_lesson_clash كان بيتطلع لتجارب وحصص الطفل كمان، والنص بيقول «للمدرّس».
// دلوقتي كود لكل جهة، والطفل أهم لو الجهتين اتعارضوا (الموظف مش هيقدر يتصرف لو الطفل مشغول حتى لو المدرس فاضي).
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf, zonedToUtc } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';
import { expectErrorBody } from './support/reason-body';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(seedSql()).run();
});

const TODAY = localDate(new Date());
const NOW = new Date().toISOString();
const PKG = 'pkg_m30_w2';
let seq = 0;
const nextWeekday = (wd: number) => {
  let d = addDays(TODAY, 1);
  while (weekdayOf(d) !== wd) d = addDays(d, 1);
  return d;
};
const slotAt = (wd: number, time: string) => zonedToUtc(nextWeekday(wd), time, CAIRO_TZ).toISOString();

async function makeTeacher(user: string) {
  const r = await req('POST', '/teachers', 'admin', { name: `OneOff Teacher ${++seq}`, gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: user });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) expect((await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' })).status).toBe(201);
  return id;
}
async function makeFamily() {
  const c = await createCard(`+1212555${String(5000 + ++seq)}`, { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'OneOff Child' });
  return { familyId: c.family.id as string, childId: (ch.json.children as any[])[0].id as string };
}
const insertTrial = (id: string, childId: string, familyId: string, teacherId: string, startsAt: string) =>
  env.DB.prepare(
    `INSERT INTO trials (id, family_id, child_id, teacher_id, starts_at, duration_min, status, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, 30, 'booked', ?6, ?6)`,
  ).bind(id, familyId, childId, teacherId, startsAt, NOW).run();
const attempt = (childId: string, teacherId: string) =>
  req('POST', '/subscriptions', 'coordinator', {
    child_id: childId, teacher_id: teacherId, package_id: PKG, currency: 'USD', tz: CAIRO_TZ,
    schedules: [{ weekday: 1, start_local: '18:00' }, { weekday: 3, start_local: '18:00' }],
  });

const TEACHER_TEXT = 'المواعيد دي بتتعارض مع تجربة أو حصة قائمة للمدرّس. غيّر الميعاد أو اختار مدرّس تاني.';
const CHILD_TEXT = 'المواعيد دي بتتعارض مع تجربة أو حصة قائمة للطفل. راجع حصص الطفل أو غيّر الميعاد.';

async function world() {
  const t1 = await makeTeacher('u_teacher');
  const t2 = await makeTeacher('u_teacher2');
  const a = await makeFamily();
  const b = await makeFamily();
  return { t1, t2, a, b };
}

it('المدرس مشغول بس (تجربة طفل تاني معاه) ← teacher_trial_or_lesson_clash بنص المدرّس', async () => {
  const w = await world();
  await insertTrial('oneoff_trial_t', w.a.childId, w.a.familyId, w.t1, slotAt(1, '18:00'));
  const r = await attempt(w.b.childId, w.t1);
  expect(r.status).toBe(409);
  expectErrorBody(r.json, 'conflict', undefined, 'teacher_trial_or_lesson_clash');
  expect((r.json as any).error.message).toBe(TEACHER_TEXT);
});

it('الطفل مشغول بس (تجربته مع مدرس تاني) ← child_trial_or_lesson_clash بنص الطفل', async () => {
  const w = await world();
  await insertTrial('oneoff_trial_c', w.b.childId, w.b.familyId, w.t2, slotAt(1, '18:00'));
  const r = await attempt(w.b.childId, w.t1);
  expect(r.status).toBe(409);
  expectErrorBody(r.json, 'conflict', undefined, 'child_trial_or_lesson_clash');
  expect((r.json as any).error.message).toBe(CHILD_TEXT);
});

it('الاتنين مشغولين ← الطفل هو الكود', async () => {
  const w = await world();
  await insertTrial('oneoff_trial_t2', w.a.childId, w.a.familyId, w.t1, slotAt(1, '18:00'));
  await insertTrial('oneoff_trial_c2', w.b.childId, w.b.familyId, w.t2, slotAt(1, '18:00'));
  const r = await attempt(w.b.childId, w.t1);
  expect(r.status).toBe(409);
  expectErrorBody(r.json, 'conflict', undefined, 'child_trial_or_lesson_clash');
});

it('من غير أي تعارض: الطلب بينجح', async () => {
  const w = await world();
  expect((await attempt(w.b.childId, w.t1)).status).toBe(201);
});

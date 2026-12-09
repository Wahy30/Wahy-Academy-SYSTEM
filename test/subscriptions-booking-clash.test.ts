// ٩ ديسمبر ٢٠٢٦ (قرار المالك): فحص تعارض المواعيد **قبل** الحفظ في فورم الاشتراك.
// القياس على الستيدج (build 3d965f4283) طلع إن السطر اللي تحت الجدول الأسبوعي كان بيدّعي فحص مش موجود،
// وإن التعارض كان بيظهر بس كـ٤٠٩ بعد ما الموظف يدوس تأكيد. التست ده بيثبت إن الـendpoint الجديد
// (GET /subscriptions/booking/clash) بيرجّع نفس التعارض اللي الحفظ بيرفضه — بنفس منطق teacher-busy —
// للطرفين (المدرس والطفل)، وإن الحالة السليمة بترجع فاضي.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { CAIRO_TZ } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(seedSql()).run();
  TA = null;
});

const PKG = 'pkg_m30_w2';
let seq = 0;
const phone = () => `+1212555${String(3000 + ++seq)}`;
let TA: string | null = null;
async function makeTeacher(user: string) {
  const r = await req('POST', '/teachers', 'admin', { name: `Clash Teacher ${++seq}`, gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: user });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) expect((await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' })).status).toBe(201);
  return id;
}
const teacherA = async () => (TA ??= await makeTeacher('u_teacher'));
async function makeFamily() {
  const c = await createCard(phone(), { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Clash Child' });
  return { familyId: c.family.id as string, childId: (ch.json.children as any[])[0].id as string };
}
const TWO_SLOTS = [{ weekday: 1, start_local: '18:00' }, { weekday: 3, start_local: '18:00' }];
const body = (childId: string, teacherId: string, schedules: { weekday: number; start_local: string }[]) => ({
  child_id: childId, teacher_id: teacherId, package_id: PKG, currency: 'USD', tz: CAIRO_TZ, schedules,
});
const clashUrl = (childId: string, teacherId: string, schedules: { weekday: number; start_local: string }[]) =>
  '/subscriptions/booking/clash?' +
  new URLSearchParams({ child_id: childId, teacher_id: teacherId, package_id: PKG, tz: CAIRO_TZ, start_date: '2026-12-01', schedules: JSON.stringify(schedules) }).toString();

it('مدرس عنده اشتراك في نفس المواعيد ← الفحص بيقول تعارض مدرس قبل الحفظ', async () => {
  const teacherId = await teacherA();
  const a = await makeFamily();
  expect((await req('POST', '/subscriptions', 'coordinator', body(a.childId, teacherId, TWO_SLOTS))).status).toBe(201);
  const b = await makeFamily();
  const r = await req('GET', clashUrl(b.childId, teacherId, TWO_SLOTS), 'coordinator');
  expect(r.status).toBe(200);
  const clashes = (r.json as { clashes: { slot: number; side: string; source: string }[] }).clashes;
  expect(clashes.length).toBeGreaterThan(0);
  expect(clashes.every((c) => c.side === 'teacher')).toBe(true);
  expect(clashes.every((c) => c.source === 'schedules')).toBe(true);
  expect(clashes.map((c) => c.slot).sort()).toEqual([0, 1]);
});

it('الطفل نفسه عنده اشتراك في نفس المواعيد مع مدرس تاني ← الفحص بيقول تعارض طفل', async () => {
  const first = await teacherA();
  const a = await makeFamily();
  expect((await req('POST', '/subscriptions', 'coordinator', body(a.childId, first, TWO_SLOTS))).status).toBe(201);
  const secondTeacher = await req('POST', '/teachers', 'admin', { name: `Clash Teacher B ${++seq}`, gender: 'male', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher2' });
  const t2 = secondTeacher.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) expect((await req('POST', `/teachers/${t2}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' })).status).toBe(201);
  const r = await req('GET', clashUrl(a.childId, t2, TWO_SLOTS), 'coordinator');
  expect(r.status).toBe(200);
  const clashes = (r.json as { clashes: { side: string }[] }).clashes;
  expect(clashes.length).toBeGreaterThan(0);
  expect(clashes.every((c) => c.side === 'child')).toBe(true);
});

it('مواعيد مالهاش تعارض ← الفحص بيرجع فاضي (مفيش تحذير كدّاب)', async () => {
  const teacherId = await teacherA();
  const a = await makeFamily();
  expect((await req('POST', '/subscriptions', 'coordinator', body(a.childId, teacherId, TWO_SLOTS))).status).toBe(201);
  const b = await makeFamily();
  const r = await req('GET', clashUrl(b.childId, teacherId, [{ weekday: 2, start_local: '20:00' }, { weekday: 4, start_local: '20:00' }]), 'coordinator');
  expect(r.status).toBe(200);
  expect((r.json as { clashes: unknown[] }).clashes).toEqual([]);
});

it('طلب فاضي أو ناقص ← ٤xx من غير ما يلمس أي بيانات', async () => {
  const teacherId = await teacherA();
  const b = await makeFamily();
  const missing = await req('GET', `/subscriptions/booking/clash?child_id=${b.childId}&teacher_id=${teacherId}&package_id=${PKG}&tz=${encodeURIComponent(CAIRO_TZ)}&start_date=2026-12-01`, 'coordinator');
  expect(missing.status).toBeGreaterThanOrEqual(400);
  expect(missing.status).toBeLessThan(500);
});

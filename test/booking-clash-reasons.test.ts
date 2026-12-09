// ٩ ديسمبر ٢٠٢٦ (D4، بعد اختبار حقيقي على ستيدج build d3c6bb06): رفض تعارض المواعيد كان بيوصل للموظف
// بالرسالة العامة «البيانات اتغيّرت من وقت ما فتحت الصفحة» لأن BookingError كانت بتمرر reason داخلي
// من غير publicReason. التست ده بيثبت إن كل رفض بقى معاه كوده في جسم الرد.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { CAIRO_TZ, localDate } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';
import { expectErrorBody } from './support/reason-body';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(seedSql()).run();
});

const PKG = 'pkg_m30_w2';
let seq = 0;
const phone = () => `+1212555${String(2000 + ++seq)}`;

async function makeTeacher(user: string) {
  const r = await req('POST', '/teachers', 'admin', { name: `Clash Teacher ${++seq}`, gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: user });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) expect((await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' })).status).toBe(201);
  return id;
}
// المدرّس بيفضل بين التستات (resetFamilies بيمسح الاشتراكات بس)، والمستخدمين المتاحين في الـseed اتنين.
let TA: string | null = null;
let TB: string | null = null;
const teacherA = async () => (TA ??= await makeTeacher('u_teacher'));
const teacherB = async () => (TB ??= await makeTeacher('u_teacher2'));
async function makeFamily() {
  const c = await createCard(phone(), { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Clash Child' });
  return { familyId: c.family.id as string, childId: (ch.json.children as any[])[0].id as string };
}
const body = (childId: string, teacherId: string, schedules: { weekday: number; start_local: string }[]) => ({
  child_id: childId, teacher_id: teacherId, package_id: PKG, currency: 'USD', tz: CAIRO_TZ, schedules,
});
const TWO_SLOTS = [{ weekday: 1, start_local: '18:00' }, { weekday: 3, start_local: '18:00' }];

it('مدرّس عنده اشتراك في نفس الميعاد ← 409 teacher_schedule_clash مش الرسالة العامة', async () => {
  const teacherId = await teacherA();
  const a = await makeFamily();
  const first = await req('POST', '/subscriptions', 'coordinator', body(a.childId, teacherId, TWO_SLOTS));
  expect(first.status).toBe(201);
  const b = await makeFamily();
  const clash = await req('POST', '/subscriptions', 'coordinator', body(b.childId, teacherId, TWO_SLOTS));
  expect(clash.status).toBe(409);
  expectErrorBody(clash.json, 'conflict', undefined, 'teacher_schedule_clash');
  expect((clash.json as any).error.message).not.toBe('البيانات اتغيّرت من وقت ما فتحت الصفحة. حدّثها وراجع التغيير قبل ما تأكّد تاني.');
});

it('موعدين متقاطعين في نفس الطلب ← 400 validation schedule_slots_overlap', async () => {
  const teacherId = await teacherB();
  const a = await makeFamily();
  const r = await req('POST', '/subscriptions', 'coordinator', body(a.childId, teacherId, [{ weekday: 1, start_local: '18:00' }, { weekday: 1, start_local: '18:00' }]));
  expect(r.status).toBe(400);
  expectErrorBody(r.json, 'validation', undefined, 'schedule_slots_overlap');
});

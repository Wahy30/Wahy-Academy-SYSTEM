// ٠٢٠٧ (٩ ديسمبر ٢٠٢٦، قرار المالك): رقم اشتراك مقروء للأسرة — SUB/YYYY/NNNNN.
// التستات دي بتقفل الشروط اللي المالك حددها للتسليم:
//   (أ) رقمين بيتولّدوا في نفس اللحظة على اشتراكين مختلفين مابيتصادموش.
//   (ب) إنشاء بيفشل ← الرقم مبيتحرقش (مفيش فجوة في التسلسل).
//   (ج) السنة بتتغيّر في القاهرة ← التسلسل بيبدأ من ١ (الحد: ٣١ ديسمبر ٢٣:٥٩ مقابل ١ يناير ٠٠:٠١).
//   (د) الترحيل على جدول فاضي آمن (صفر صفوف = مفيش خطأ)، والترقيم بيبدأ من 00001.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { CAIRO_TZ } from '../src/shared/time';
import { subscriptionReference, subscriptionReferencePrefix } from '../src/modules/subscriptions/create-ops';
import { createCard, n, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(seedSql()).run();
  TA = null;
});

const PKG = 'pkg_m30_w2';
let seq = 0;
const phone = () => `+1212555${String(4000 + ++seq)}`;
let TA: string | null = null;
async function makeTeacher(user = 'u_teacher') {
  const r = await req('POST', '/teachers', 'admin', { name: `Ref Teacher ${++seq}`, gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 1200, user_id: user });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) expect((await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '08:00', end_local: '23:00' })).status).toBe(201);
  return id;
}
async function teacherA() {
  if (TA) return TA;
  return (TA = await makeTeacher());
}
async function makeFamily() {
  const c = await createCard(phone(), { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Ref Child' });
  return { familyId: c.family.id as string, childId: (ch.json.children as any[])[0].id as string };
}
const body = (childId: string, teacherId: string, schedules: { weekday: number; start_local: string }[]) => ({
  child_id: childId, teacher_id: teacherId, package_id: PKG, currency: 'USD', tz: CAIRO_TZ, schedules,
});
const refOf = async (id: string) => (await env.DB.prepare('SELECT reference FROM subscriptions WHERE id = ?1').bind(id).first<{ reference: string | null }>())?.reference ?? null;
const allRefs = async () =>
  (await env.DB.prepare('SELECT reference FROM subscriptions WHERE reference IS NOT NULL ORDER BY reference').all<{ reference: string }>()).results.map((r) => r.reference);

it('(أ) إنشاءين في نفس اللحظة على طفلين مختلفين ← رقمين مختلفين ومتسلسلين', async () => {
  // مدرسين مختلفين: حارس «لقطة مواعيد المدرس» بيرفض إنشاءين متزامنين لنفس المدرس (سلوك قائم، مش موضوع التست ده).
  const t1 = await makeTeacher('u_teacher'), t2 = await makeTeacher('u_teacher2');
  const a = await makeFamily();
  const b = await makeFamily();
  const [r1, r2] = await Promise.all([
    req('POST', '/subscriptions', 'coordinator', body(a.childId, t1, [{ weekday: 1, start_local: '09:00' }, { weekday: 3, start_local: '09:00' }])),
    req('POST', '/subscriptions', 'coordinator', body(b.childId, t2, [{ weekday: 2, start_local: '11:00' }, { weekday: 4, start_local: '11:00' }])),
  ]);
  if (r1.status !== 201 || r2.status !== 201) throw new Error(`statuses ${r1.status}/${r2.status} bodies ${JSON.stringify(r1.json)} ${JSON.stringify(r2.json)}`);
  const id1 = (r1.json as any).subscription.id as string, id2 = (r2.json as any).subscription.id as string;
  const [ref1, ref2] = [await refOf(id1), await refOf(id2)];
  expect(ref1).toMatch(/^SUB\/\d{4}\/\d{5}$/);
  expect(ref2).toMatch(/^SUB\/\d{4}\/\d{5}$/);
  expect(ref1).not.toBe(ref2);
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions WHERE reference IS NOT NULL')).toBe(2);
  // مفيش رقم متكرر ولا فجوة: الرقمين هما 00001 و00002 بنفس السنة.
  expect([ref1!, ref2!].map((r) => Number(r.slice(-5))).sort()).toEqual([1, 2]);
});

it('(ب) إنشاء بيفشل ← الرقم مبيتحرقش (التسلسل بيفضل متصل)', async () => {
  const teacherId = await teacherA();
  const a = await makeFamily();
  const slots = [{ weekday: 1, start_local: '13:00' }, { weekday: 3, start_local: '13:00' }];
  expect((await req('POST', '/subscriptions', 'coordinator', body(a.childId, teacherId, slots))).status).toBe(201);
  // محاولة بتفشل: نفس المدرس في نفس الميعاد لطفل تاني ← 409 من فحص teacher-busy.
  const b = await makeFamily();
  const failed = await req('POST', '/subscriptions', 'coordinator', body(b.childId, teacherId, slots));
  expect(failed.status).toBe(409);
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(1);
  // اللي بعده بياخد 00002، مش 00003: الرقم اللي اتحسب للمحاولة الفاشلة ماتحرقش.
  const c = await makeFamily();
  const ok = await req('POST', '/subscriptions', 'coordinator', body(c.childId, teacherId, [{ weekday: 2, start_local: '15:00' }, { weekday: 5, start_local: '15:00' }]));
  expect(ok.status).toBe(201);
  expect(await allRefs()).toEqual(['SUB/' + new Date().toISOString().slice(0, 4) + '/00001', 'SUB/' + new Date().toISOString().slice(0, 4) + '/00002'].sort());
});

it('(ج) الحد سنة القاهرة: ٣١ ديسمبر ٢٣:٥٩ مقابل ١ يناير ٠٠:٠١ ← التسلسل بيبدأ من ١ في السنة الجديدة', () => {
  // القاهرة = UTC+2 شتاءً (EET)، فـ٢١:٥٩Z = ٢٣:٥٩ القاهرة يوم ٣١ ديسمبر، و٢٢:٠١Z = ٠٠:٠١ القاهرة يوم ١ يناير.
  const before = new Date('2026-12-31T21:59:00.000Z');
  const after = new Date('2026-12-31T22:01:00.000Z');
  expect(subscriptionReferencePrefix(before)).toBe('SUB/2026/');
  expect(subscriptionReferencePrefix(after)).toBe('SUB/2027/');
  // أعلى رقم في النطاق الجديد = ٠ (سنة جديدة) ⇒ أول رقم فيها 00001، مش 00043.
  expect(subscriptionReference(subscriptionReferencePrefix(after), 0)).toBe('SUB/2027/00001');
  expect(subscriptionReference(subscriptionReferencePrefix(before), 42)).toBe('SUB/2026/00043');
});

it('(د) الترحيل على جدول فاضي آمن، والترقيم بيبدأ من 00001', async () => {
  // resetFamilies بتمسح الاشتراكات كلها — الحالة دي هي «قاعدة جديدة فاضية» اللي البرودكشن هيبدأ منها.
  await resetFamilies();
  await env.DB.prepare(seedSql()).run(); // resetFamilies بتمسح كل حاجة، والقايمة السعرية جزء من الـseed
  TA = null; // resetFamilies بتمسح المدرسين كمان — المعرّف المتخزن بيبقى ميّت.
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
  // نفس جملة الملء اللي في 0207 (WHERE reference IS NULL) على صفر صفوف: مفيش خطأ ومفيش صف اتغيّر.
  await env.DB.prepare("UPDATE subscriptions SET reference = 'SUB/0000/00000' WHERE reference IS NULL").run();
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions WHERE reference IS NOT NULL')).toBe(0);
  const teacherId = await teacherA();
  const a = await makeFamily();
  const r = await req('POST', '/subscriptions', 'coordinator', body(a.childId, teacherId, [{ weekday: 1, start_local: '10:00' }, { weekday: 3, start_local: '10:00' }]));
  if (r.status !== 201) throw new Error(`empty-table create ${r.status} ${JSON.stringify(r.json)}`);
  expect(await refOf((r.json as any).subscription.id)).toMatch(/^SUB\/\d{4}\/00001$/);
});

it('بحث بالرقم من السيرفر: القايمة بترجّع الاشتراك بالرقم، والرقم الغلط بيترفض', async () => {
  const teacherId = await teacherA();
  const a = await makeFamily();
  const created = await req('POST', '/subscriptions', 'coordinator', body(a.childId, teacherId, [{ weekday: 1, start_local: '17:00' }, { weekday: 3, start_local: '17:00' }]));
  expect(created.status).toBe(201);
  const id = (created.json as any).subscription.id as string;
  const reference = (await refOf(id))!;
  const hit = await req('GET', '/subscriptions?reference=' + encodeURIComponent(reference), 'coordinator');
  expect(hit.status).toBe(200);
  const rows = (hit.json as any).subscriptions as { id: string; reference: string | null }[];
  expect(rows.map((r) => r.id)).toEqual([id]);
  expect(rows[0]!.reference).toBe(reference);
  const miss = await req('GET', '/subscriptions?reference=' + encodeURIComponent('SUB/1999/99999'), 'coordinator');
  expect(miss.status).toBe(200);
  expect((miss.json as any).subscriptions).toEqual([]);
  const bad = await req('GET', '/subscriptions?reference=not-a-number', 'coordinator');
  expect(bad.status).toBeGreaterThanOrEqual(400);
  expect(bad.status).toBeLessThan(500);
});

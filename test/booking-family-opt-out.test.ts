// قرار المالك (٩ ديسمبر ٢٠٢٦): «سلوك متغطي في الشاشة بس = مش متغطي».
// أسرة طلبت وقف التواصل كانت الشاشة بتمنعها والحجز من السيرفر كان بيعدّي (checkPlan مكانش بيفحص
// contact_opt_out، والفحص القديم كان بيغطي محذوفة/مدموجة/مجهولة الهوية/غير مؤهلة بس).
// التست ده بيختبر **السيرفر**: الكود اللي رجع، والنص اللي الموظف بيقراه من مصدره المشترك،
// وإن الفلاج هو السبب (نفس الأسرة بتعدّي لما الفلاج يتشال) — مش رفض عابر جاي من شرط تاني.
// ملاحظة (٩ ديسمبر ٢٠٢٦): التست ده مايستوردش حاجة من الواجهة (`web/form` ولا `ui/validation`) —
// ده تست سيرفر، ومشروع `tsconfig.test.json` مالوش jsx. أي تأكيد على نصوص الكتالوج مكانه تست ويب.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { CAIRO_TZ } from '../src/shared/time';
import { REASON_TEXT } from '../src/shared/reason-text';
import { createCard, req, resetFamilies } from './support/families-harness';
import { expectErrorBody } from './support/reason-body';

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

async function teacher() {
  if (TA) return TA;
  const r = await req('POST', '/teachers', 'admin', { name: `OptOut Teacher ${++seq}`, gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher' });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) expect((await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' })).status).toBe(201);
  return (TA = id);
}

async function family() {
  const c = await createCard(phone(), { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'OptOut Child' });
  return { familyId: c.family.id as string, childId: (ch.json.children as any[])[0].id as string };
}

const setOptOut = (familyId: string, v: 0 | 1) =>
  env.DB.prepare('UPDATE families SET contact_opt_out = ?1 WHERE id = ?2').bind(v, familyId).run();

it('أسرة وقفت التواصل ← 409 family_contact_stopped من السيرفر، وبنفس النص العربي', async () => {
  const teacherId = await teacher();
  const f = await family();
  await setOptOut(f.familyId, 1);
  const body = { child_id: f.childId, teacher_id: teacherId, package_id: PKG, currency: 'USD', tz: CAIRO_TZ, schedules: [{ weekday: 1, start_local: '18:00' }, { weekday: 3, start_local: '18:00' }] };
  const r = await req('POST', '/subscriptions', 'coordinator', body);
  expect(r.status).toBe(409);
  const e = expectErrorBody(r.json, 'conflict', undefined, 'family_contact_stopped');
  // النص بالحرف: سبب الأسرة المتوقفة، مش الرسالة العامة «البيانات اتغيّرت».
  expect(e.message).toBe(REASON_TEXT.family_contact_stopped);
  expect(e.message).not.toBe(REASON_TEXT.record_changed);
  // الفلاج هو السبب: نفس الأسرة ونفس الميعاد بيعدّوا لما الفلاج يتشال.
  await setOptOut(f.familyId, 0);
  expect((await req('POST', '/subscriptions', 'coordinator', body)).status).toBe(201);
});

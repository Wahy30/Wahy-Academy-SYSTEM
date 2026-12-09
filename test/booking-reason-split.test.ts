// QA ٧ ديسمبر ٢٠٢٦: رسالة «المدرس مش مفعّل أو مش متاح» كانت بتطلع لـ٣ حالات مختلفة (١٤ محاولة اتقفلت بالسبب الغلط).
// كل حالة بقى لها كود سبب ونص عربي يقول السبب الحقيقي، وفرق التوقيت بيسمّي التوقيتين.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';
import { expectErrorBody } from './support/reason-body';

const NY = 'America/New_York';
const D1 = addDays(localDate(new Date()), 1);
const PKG = 'pkg_m30_w2';

beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n')).run();
});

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
async function familyId(phone: string) {
  const c = await createCard(phone, { timezone: NY });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  return (ch.json.children as any[])[0].id as string;
}
function body(childId: string, teacherId: string, start = '10:00') {
  return { child_id: childId, teacher_id: teacherId, package_id: PKG, currency: 'USD', tz: CAIRO_TZ,
    schedules: [{ weekday: weekdayOf(D1), start_local: start }, { weekday: weekdayOf(addDays(D1, 3)), start_local: start }] };
}

describe('سبب رفض الحجز بيقول الحالة الحقيقية', () => {
  it('الميعاد برّه الإتاحة ← teacher_outside_availability', async () => {
    const t = await teacher(), child = await familyId('+12125550901');
    const r = await req('POST', '/subscriptions', 'coordinator', body(child, t));
    expect(r.status).toBe(409);
    expectErrorBody(r.json, 'conflict', undefined, 'teacher_outside_availability');
    expect(r.json.error.message).toContain('برّه إتاحة المدرس');
  });

  it('نفس الساعة لكن بتوقيت المدرس ← teacher_timezone_mismatch بتوقيتين مسمّيين', async () => {
    const t = await teacher(), child = await familyId('+12125550902');
    await env.DB.prepare("UPDATE teacher_availability SET tz = ?2 WHERE teacher_id = ?1").bind(t, NY).run();
    // ٢٠:٠٠ القاهرة = ١٣:٠٠ نيويورك (برّه الإتاحة)، لكن ٢٠:٠٠ جوه إتاحة المدرس بتوقيته هو ← الفرق توقيت مش إتاحة.
    const r = await req('POST', '/subscriptions', 'coordinator', body(child, t, '20:00'));
    expect(r.status).toBe(409);
    expectErrorBody(r.json, 'conflict', undefined, 'teacher_timezone_mismatch');
    expect(r.json.error.message).toContain('نيويورك');   // توقيت المدرس
    expect(r.json.error.message).toContain('القاهرة');   // توقيت الأسرة/الحجز
  });

  it('الميعاد جوه الإتاحة في جزء من السنة وبرّاها في أسابيع فرق التوقيت الصيفي ← teacher_availability_dst_gap', async () => {
    const t = await teacher(), child = await familyId('+12125550905');
    // إتاحة المدرس بتوقيت الرياض (مافيش توقيت صيفي) ١٦:٠٠–٢٣:٠٠، والحجز بتوقيت القاهرة (فيها توقيت صيفي):
    // ١٥:٣٠ القاهرة = ١٦:٣٠ الرياض في الشتا (جوه) و= ١٥:٣٠ الرياض في الصيف (برّه) ← فرق التوقيت الصيفي.
    await env.DB.prepare("UPDATE teacher_availability SET tz = 'Asia/Riyadh' WHERE teacher_id = ?1").bind(t).run();
    const r = await req('POST', '/subscriptions', 'coordinator', body(child, t, '15:30'));
    expect(r.status).toBe(409);
    expectErrorBody(r.json, 'conflict', undefined, 'teacher_availability_dst_gap');
    expect(r.json.error.message).toContain('الرياض');
    expect(r.json.error.message).toContain('القاهرة');
    expect(r.json.error.message).toContain('توقيت صيفي');
    // D7 (٩ ديسمبر ٢٠٢٦): التوقيتين بيوصلوا للواجهة منظمين في `details` — الواجهة بتبني منهم الجملة مرة واحدة
    // بدل ما تعرض النص العام فوق ونص السيرفر الحر تحته.
    expect((r.json as { error: { details?: Record<string, string> } }).error.details).toEqual({ family: 'القاهرة', teacher: 'الرياض' });
  });

  it('ملف المدرس موقوف ← teacher_inactive', async () => {
    const t = await teacher(), child = await familyId('+12125550903');
    await env.DB.prepare('UPDATE teachers SET active = 0 WHERE id = ?1').bind(t).run();
    const r = await req('POST', '/subscriptions', 'coordinator', body(child, t));
    expect(r.status).toBe(409);
    expectErrorBody(r.json, 'conflict', undefined, 'teacher_inactive');
  });

  it('المدرس مش مربوط بحساب ← teacher_not_linked', async () => {
    const t = await teacher(), child = await familyId('+12125550904');
    await env.DB.prepare('UPDATE teachers SET user_id = NULL WHERE id = ?1').bind(t).run();
    const r = await req('POST', '/subscriptions', 'coordinator', body(child, t));
    expect(r.status).toBe(409);
    expectErrorBody(r.json, 'conflict', undefined, 'teacher_not_linked');
  });
});

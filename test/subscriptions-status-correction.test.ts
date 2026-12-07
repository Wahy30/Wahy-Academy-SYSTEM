// قرار أحمد ٧ ديسمبر ٢٠٢٦: تصحيح حالة حصة اتسجلت غلط — المسار الكامل (حصة اتسجلت held ترجع scheduled بمراجعة وحدث).
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => { await resetFamilies(); await env.DB.prepare(seedSql()).run(); });

const TODAY = localDate(new Date()), PAST = addDays(TODAY, -30), YESTERDAY = addDays(TODAY, -1);
const uuid = () => crypto.randomUUID();

async function teacher() {
  const r = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher' });
  if (r.status !== 201) throw new Error(`teacher ${r.status}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
  return id;
}
async function family() {
  const c = await createCard('+12025550312', { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  return (ch.json.children as { id: string }[])[0]!.id;
}
/** اشتراك قديم + حصص مرتجعة، وبعدين أول حصة بتتسجل held عن طريق مسار الحضور نفسه. */
async function heldLesson() {
  const t = await teacher(), childId = await family();
  const sub = await req('POST', '/subscriptions', 'owner', { child_id: childId, teacher_id: t, package_id: 'pkg_m60_w2', currency: 'USD', tz: CAIRO_TZ, start_date: PAST, backdate_reason: 'إدخال الاشتراكات الحالية في النظام', schedules: [{ weekday: weekdayOf(PAST), start_local: '16:00' }, { weekday: weekdayOf(addDays(PAST, 3)), start_local: '16:00' }] });
  if (sub.status !== 201) throw new Error('sub ' + sub.status + ' ' + JSON.stringify(sub.json));
  const subId = sub.json.subscription.id as string;
  expect((await req('POST', `/subscriptions/${subId}/backfill`, 'owner', { from: PAST, to: YESTERDAY, reason: 'تسجيل حصص الشهر اللي فات' })).status).toBe(200);
  const row = await env.DB.prepare('SELECT id, updated_at FROM lessons WHERE subscription_id=?1 AND deleted_at IS NULL ORDER BY local_date LIMIT 1').bind(subId).first<{ id: string; updated_at: string }>();
  expect(row).not.toBeNull();
  const marked = await req('POST', `/lessons/${row!.id}/attendance`, 'admin', { status: 'held', expected_updated_at: row!.updated_at });
  expect(marked.status).toBe(200);
  return { lessonId: row!.id, updatedAt: marked.json.lesson.updated_at as string };
}

describe('تصحيح حالة حصة', () => {
  it('حصة held ترجع scheduled مع صف مراجعة وحدث، وإعادة نفس المفتاح idempotent', async () => {
    const { lessonId } = await heldLesson();
    const body = { expected_status: 'held', target_status: 'scheduled', reason_code: 'recorded_by_mistake', idempotency_key: uuid() };
    const r = await req('POST', `/lessons/${lessonId}/status-correction`, 'admin', body);
    expect(r.status).toBe(200);
    expect(r.json.lesson.status).toBe('scheduled');
    const audit = await env.DB.prepare("SELECT before_json, after_json FROM audit_log WHERE entity='lessons' AND entity_id=?1 AND action='status_correction'").bind(lessonId).all<{ before_json: string; after_json: string }>();
    expect(audit.results).toHaveLength(1);
    expect(JSON.parse(audit.results[0]!.before_json)).toMatchObject({ status: 'held' });
    expect(JSON.parse(audit.results[0]!.after_json)).toMatchObject({ status: 'scheduled', reason_code: 'recorded_by_mistake' });
    const replay = await req('POST', `/lessons/${lessonId}/status-correction`, 'admin', body);
    expect(replay.status).toBe(200); // نفس المفتاح = نفس النتيجة
    const after = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity='lessons' AND entity_id=?1 AND action='status_correction'").bind(lessonId).first<{ n: number }>();
    expect(after!.n).toBe(1); // مفيش صف مراجعة تاني
  });
  it('expected_status مش مطابق ← 409 من غير أي كتابة', async () => {
    const { lessonId } = await heldLesson();
    const r = await req('POST', `/lessons/${lessonId}/status-correction`, 'admin', { expected_status: 'student_absent', target_status: 'scheduled', reason_code: 'recorded_by_mistake', idempotency_key: uuid() });
    expect(r.status).toBe(409);
    const st = await env.DB.prepare('SELECT status FROM lessons WHERE id=?1').bind(lessonId).first<{ status: string }>();
    expect(st!.status).toBe('held');
  });
});

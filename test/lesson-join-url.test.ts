// 0091 + 0092 رابط الحصة: https بس، الكتابة لأصحاب subscriptions.attendance (المدرس لحصصه بس) + افتراضي لكل مدرس، والظهور لأصحاب subscriptions.attendance (المدرس لحصصه بس). بيانات وهمية.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { validJoinUrl } from '../src/modules/subscriptions/keys';
import { createCard, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => { await resetFamilies(); await env.DB.prepare(seedSql()).run(); });
const D1 = addDays(localDate(new Date()), 1);
const LINK = 'https://meet.example.test/abc-defg-hij';

async function teacher(user = 'u_teacher', extra: Record<string, unknown> = {}) {
  const r = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: user, ...extra });
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
  return id;
}
async function lessonFor(phone: string, teacherId: string) {
  const c = await createCard(phone, { timezone: 'America/New_York' });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  const childId = (ch.json.children as any[])[0].id as string;
  const s = await req('POST', '/subscriptions', 'coordinator', { child_id: childId, teacher_id: teacherId, package_id: 'pkg_m30_w2', currency: 'USD', tz: CAIRO_TZ,
    schedules: [{ weekday: weekdayOf(D1), start_local: '19:00' }, { weekday: weekdayOf(addDays(D1, 3)), start_local: '19:00' }] });
  if (s.status !== 201) throw new Error(`subscribe ${s.status} ${JSON.stringify(s.json)}`);
  const sub = s.json.subscription as any;
  const l = await env.DB.prepare('SELECT * FROM lessons WHERE subscription_id = ?1 ORDER BY starts_at LIMIT 1').bind(sub.id).first<any>();
  return { sub, l: l! };
}
const list = (role: any, subId: string) => req('GET', `/lessons?subscription_id=${subId}`, role);

describe('validJoinUrl', () => {
  it('https بس، host حقيقي، من غير user:pass ولا مسافات', () => {
    for (const ok of [LINK, 'https://zoom.us/j/123456789?pwd=abc', 'https://meet.google.com/abc-defg-hij']) expect(validJoinUrl(ok)).toBe(true);
    for (const bad of ['http://meet.example.test/x', 'javascript:alert(1)', 'https://user:pw@meet.example.test/x', 'https://meet.example.test/a b', 'https://localhost/x', 'ftp://x.test/a', '', null, 5, 'https://' + 'a'.repeat(500) + '.test'])
      expect(validJoinUrl(bad)).toBe(false);
  });
});

describe('POST /lessons/:id/join-url', () => {
  it('التنسيق بيحط الرابط، والمدرس صاحب الحصة بيشوفه، والمبيعات والتسويق لأ', async () => {
    const t = await teacher();
    const { sub, l } = await lessonFor('+12125550971', t);
    const r = await req('POST', `/lessons/${l.id}/join-url`, 'coordinator', { join_url: LINK, expected_updated_at: l.updated_at });
    expect(r.status).toBe(200);
    expect(r.json.lesson.join_url).toBe(LINK);
    const row = await env.DB.prepare('SELECT join_url FROM lessons WHERE id = ?1').bind(l.id).first<any>();
    expect(row.join_url).toBe(LINK);
    const mine = (await list('teacher', sub.id)).json.lessons.find((x: any) => x.id === l.id);
    expect(mine.join_url).toBe(LINK);
    for (const role of ['admin', 'owner', 'coordinator']) expect((await list(role, sub.id)).json.lessons.find((x: any) => x.id === l.id).join_url).toBe(LINK);
    const sales = await list('sales', sub.id);
    expect(sales.status).toBe(200);
    expect(sales.json.lessons.every((x: any) => !('join_url' in x))).toBe(true);
    expect((await list('marketing', sub.id)).json.lessons ?? []).toSatisfy((rows: any[]) => rows.every((x) => !('join_url' in x)));
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'lessons' AND entity_id = ?1 AND action = 'join_url'").bind(l.id).first('n')).toBe(1);
  });

  it('مدرس تاني مبيشوفش الحصة ولا رابطها', async () => {
    await teacher();
    const t2 = await teacher('u_teacher2', { confirm_duplicate: true });
    const { sub, l } = await lessonFor('+12125550972', t2);
    await req('POST', `/lessons/${l.id}/join-url`, 'coordinator', { join_url: LINK, expected_updated_at: l.updated_at });
    const asOther = await list('teacher', sub.id); // u_teacher مش صاحب الحصة
    expect(asOther.status).toBe(200);
    expect(asOther.json.lessons).toEqual([]);
    expect(JSON.stringify(asOther.json)).not.toContain(LINK);
  });

  it('المبيعات والتسويق مش مسموحلهم يكتبوا · http مرفوض · null بيشيل الرابط · الحصة المؤجلة بتاخد نفس الرابط', async () => {
    const t = await teacher();
    const { l } = await lessonFor('+12125550973', t);
    for (const role of ['sales', 'marketing']) expect((await req('POST', `/lessons/${l.id}/join-url`, role as any, { join_url: LINK, expected_updated_at: l.updated_at })).status).toBe(403);
    expect((await req('POST', `/lessons/${l.id}/join-url`, 'coordinator', { join_url: 'http://meet.example.test/x', expected_updated_at: l.updated_at })).status).toBe(400);
    const set = await req('POST', `/lessons/${l.id}/join-url`, 'coordinator', { join_url: LINK, expected_updated_at: l.updated_at });
    expect((await req('POST', `/lessons/${l.id}/join-url`, 'coordinator', { join_url: LINK, expected_updated_at: l.updated_at })).status).toBe(409);
    const moved = await req('POST', `/lessons/${l.id}/reschedule`, 'coordinator', { changed_by_party: 'academy', starts_at: new Date(Date.parse(l.starts_at) + 60 * 60_000).toISOString(), expected_updated_at: set.json.lesson.updated_at });
    expect(moved.status).toBe(201);
    const next = moved.json.replacement ?? moved.json.lesson;
    const replacement = await env.DB.prepare("SELECT * FROM lessons WHERE id = (SELECT rescheduled_to_id FROM lessons WHERE id = ?1)").bind(l.id).first<any>();
    expect(replacement.join_url).toBe(LINK);
    expect(next).toBeTruthy();
    const cleared = await req('POST', `/lessons/${replacement.id}/join-url`, 'coordinator', { join_url: null, expected_updated_at: replacement.updated_at });
    expect(cleared.status).toBe(200);
    expect(cleared.json.lesson.join_url).toBeNull();
  });

  it('المدرس بيحط رابط حصته بنفسه · مدرس تاني لأ', async () => {
    const t = await teacher();
    const t2 = await teacher('u_teacher2', { confirm_duplicate: true });
    const { l } = await lessonFor('+12125550975', t);
    const { l: other } = await lessonFor('+12125550976', t2);
    const r = await req('POST', `/lessons/${l.id}/join-url`, 'teacher', { join_url: LINK, expected_updated_at: l.updated_at });
    expect(r.status).toBe(200);
    expect(r.json.lesson.join_url).toBe(LINK);
    expect(r.json.lesson.join_url_source).toBe('lesson');
    expect((await req('POST', `/lessons/${other.id}/join-url`, 'teacher', { join_url: LINK, expected_updated_at: other.updated_at })).status).toBe(404);
  });

  it('الرابط الافتراضي للمدرس: المدرس بيحطه لنفسه، الحصة من غير رابط بتستخدمه، ورابط الحصة بيغلبه، والمبيعات مبتشوفوش', async () => {
    const t = await teacher();
    const t2 = await teacher('u_teacher2', { confirm_duplicate: true });
    const { sub, l } = await lessonFor('+12125550977', t);
    const DEF = 'https://meet.example.test/teacher-room';
    for (const role of ['sales', 'marketing']) expect((await req('POST', `/teachers/${t}/default-join-url`, role as any, { default_join_url: DEF })).status).toBe(403);
    expect((await req('POST', `/teachers/${t2}/default-join-url`, 'teacher', { default_join_url: DEF })).status).toBe(404);
    expect((await req('POST', `/teachers/${t}/default-join-url`, 'teacher', { default_join_url: 'http://x.test/a' })).status).toBe(400);
    const set = await req('POST', `/teachers/${t}/default-join-url`, 'teacher', { default_join_url: DEF });
    expect(set.status).toBe(200);
    expect(set.json.default_join_url).toBe(DEF);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'teachers' AND entity_id = ?1 AND action = 'default_join_url'").bind(t).first('n')).toBe(1);
    const viaDefault = (await list('teacher', sub.id)).json.lessons.find((x: any) => x.id === l.id);
    expect(viaDefault.join_url).toBe(DEF);
    expect(viaDefault.join_url_source).toBe('teacher');
    const sales = await req('GET', `/teachers/${t}`, 'sales');
    expect(sales.status).toBe(200);
    expect('default_join_url' in sales.json).toBe(false);
    expect(JSON.stringify((await list('sales', sub.id)).json)).not.toContain(DEF);
    await req('POST', `/lessons/${l.id}/join-url`, 'coordinator', { join_url: LINK, expected_updated_at: l.updated_at });
    const own = (await list('teacher', sub.id)).json.lessons.find((x: any) => x.id === l.id);
    expect(own.join_url).toBe(LINK);
    expect(own.join_url_source).toBe('lesson');
    expect((await req('POST', `/teachers/${t}/default-join-url`, 'coordinator', { default_join_url: null })).json.default_join_url).toBeNull();
    await expect(env.DB.prepare('UPDATE teachers SET default_join_url = ?2 WHERE id = ?1').bind(t, 'http://x.test/a').run()).rejects.toThrow();
  }, 15000); // بياخد ~7.5 ثانية على الرنر مقابل 5 محليًا — رفع مؤقت، مش إخفاء فشل

  it('الـ DB نفسها بترفض http', async () => {
    const t = await teacher();
    const { l } = await lessonFor('+12125550974', t);
    await expect(env.DB.prepare('UPDATE lessons SET join_url = ?2 WHERE id = ?1').bind(l.id, 'http://meet.example.test/x').run()).rejects.toThrow();
  });
});

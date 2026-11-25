// مهمة ٧ — مراجعة PR #8 التانية H-03: ملف المدرس اتعلق ← الدخول والجلسة الشغالة بيقفوا من لحظة الـ commit،
// من غير ما نستنى حدث إلغاء الجلسات (الـ outbox). بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { loginFull, PW, resetAuth, seedUser, send } from './support/auth-harness';

beforeEach(resetAuth);

const profile = (id: string, userId: string, active = 1) =>
  env.DB.prepare(`INSERT INTO teachers (id, user_id, name, gender, max_weekly_minutes, active, created_at, updated_at) VALUES (?1, ?2, 'Fake Teacher', 'female', 600, ?3, ?4, ?4)`)
    .bind(id, userId, active, new Date().toISOString()).run();

describe('H-03: تعليق ملف المدرس بيقفل الدخول فورًا', () => {
  it('قفل الملف العادي (مش تعليق طوارئ): الجلسة ← 401 · دخول جديد ← 401 بنفس رسالة البيانات الغلط · رجوع الملف ← الدخول يرجع (التعليق تحت: الجلسة ميتة للأبد)', async () => {
    const u = await seedUser('teacher');
    await profile('tch_h03', u.id);
    const cookie = await loginFull(u);
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(200);
    // قفل عادي (active = 0 من غير علامة تعليق) — من غير outbox ولا زيادة auth_version.
    await env.DB.prepare(`UPDATE teachers SET active = 0 WHERE id = 'tch_h03'`).run();
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(401);
    const again = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '203.0.113.31' });
    expect(again.status).toBe(401);
    expect(JSON.stringify(again.json)).toContain('invalid username or password');
    await env.DB.prepare(`UPDATE teachers SET active = 1 WHERE id = 'tch_h03'`).run();
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(200);
  });

  it('حساب مدرس لسه ملوش ملف بيدخل عادي · الأدوار التانية مش متأثرة', async () => {
    const t = await seedUser('teacher');
    expect((await send('GET', '/auth/me', { cookie: await loginFull(t) })).status).toBe(200);
    const s = await seedUser('sales');
    await profile('tch_h03_s', s.id, 0); // ربط غلط بملف متقفل مبيأثرش على غير المدرس
    expect((await send('GET', '/auth/me', { cookie: await loginFull(s) })).status).toBe(200);
  });
});

describe('H-03 (المراجعة التالتة): التعليق بيقتل الجلسات في نفس الـ batch وللأبد', () => {
  async function setup() {
    const admin = await seedUser('admin', { totp: true });
    const adminCookie = await loginFull(admin, '203.0.113.40');
    const u = await seedUser('teacher');
    await profile('tch_h03b', u.id);
    const cookie = await loginFull(u, '203.0.113.41');
    return { adminCookie, u, cookie };
  }
  const prof = async (cookie: string) => (await send('GET', '/teachers/tch_h03b', { cookie })).json.teacher;

  it('علامة التعليق لوحدها (من غير الحدث ولا auth_version) بتقفل الجلسة · رجوع الملف مبيرجّعهاش · دخول جديد بيعدي', async () => {
    const { u, cookie } = await setup();
    const v0 = (await env.DB.prepare('SELECT auth_version AS v FROM users WHERE id = ?1').bind(u.id).first<{ v: number }>())!.v;
    // نفس الـ UPDATE اللي التعليق بيعمله، من غير outbox.
    const at = new Date().toISOString();
    await env.DB.prepare("UPDATE teachers SET active = 0, suspended_at = ?2, suspended_user_id = ?3 WHERE id = ?1").bind('tch_h03b', at, u.id).run();
    expect((await env.DB.prepare('SELECT auth_version AS v FROM users WHERE id = ?1').bind(u.id).first<{ v: number }>())!.v).toBe(v0);
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(401);
    await env.DB.prepare("UPDATE teachers SET active = 1 WHERE id = 'tch_h03b'").run();
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(401); // الجلسة القديمة ميتة للأبد
    const fresh = await loginFull(u, '203.0.113.42');
    expect((await send('GET', '/auth/me', { cookie: fresh })).status).toBe(200);
  });

  it('عن طريق الـ API: تعليق ← الجلسة 401 · فك الملف من الحساب أو تغيير الدور مبيرفعش التعليق · حساب مدرس جديد من غير ملف بيدخل', async () => {
    const { adminCookie, u, cookie } = await setup();
    const p = await prof(adminCookie);
    expect((await send('POST', '/teachers/tch_h03b/suspend', { cookie: adminCookie, body: { reason_key: 'conduct', note: 'Fake written reason', expected_updated_at: p.updated_at } })).status).toBe(200);
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(401);
    expect(await env.DB.prepare("SELECT suspended_user_id AS id FROM teachers WHERE id = 'tch_h03b'").first()).toEqual({ id: u.id });
    // فك الربط (مفيش حجوزات) — العلامة فاضلة على الحساب.
    const p2 = await prof(adminCookie);
    expect((await send('PATCH', '/teachers/tch_h03b', { cookie: adminCookie, body: { user_id: null, expected_updated_at: p2.updated_at } })).status).toBe(200);
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '203.0.113.43' })).status).toBe(401);
    // دور تاني ← برضه ممنوع لحد ما التعليق يترفع.
    await env.DB.prepare("UPDATE users SET role = 'sales' WHERE id = ?1").bind(u.id).run();
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '203.0.113.44' })).status).toBe(401);
    // حساب مدرس جديد خالص (ملوش ملف ولا تعليق) ← بيدخل.
    const nu = await seedUser('teacher');
    expect((await send('GET', '/auth/me', { cookie: await loginFull(nu, '203.0.113.45') })).status).toBe(200);
    // رفع التعليق = تفعيل الملف تاني ← دخول جديد بيعدي.
    const p3 = await prof(adminCookie);
    expect((await send('PATCH', '/teachers/tch_h03b', { cookie: adminCookie, body: { active: true, expected_updated_at: p3.updated_at } })).status).toBe(200);
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '203.0.113.46' })).status).toBe(200);
  });
});

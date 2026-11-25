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
  it('جلسة شغالة ← 401 من غير ما الحدث يشتغل · دخول جديد ← 401 بنفس رسالة البيانات الغلط · رجوع الملف ← الدخول يرجع', async () => {
    const u = await seedUser('teacher');
    await profile('tch_h03', u.id);
    const cookie = await loginFull(u);
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(200);
    // التعليق نفسه (active = 0) — من غير outbox ولا زيادة auth_version.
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

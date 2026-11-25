// مراجعة الأمان نقطة ٦ — دخول شغال ميقدرش يطلّع جلسة بعد reset الباسورد أو إلغاء الجلسات (migration 0009).
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { codeFor, loginFull, PW, resetAuth, seedUser, send } from './support/auth-harness';
import { count } from './support/harness';

beforeEach(resetAuth);

describe('auth_version', () => {
  it('دخول في نص الطريق (مستني 2FA) + المالك عمل reset للباسورد ← الكود الصح ميطلّعش جلسة', async () => {
    const owner = await seedUser('owner', { totp: true });
    const admin = await seedUser('admin', { totp: true });
    const ownerCookie = await loginFull(owner, '203.0.113.10');
    const step1 = await send('POST', '/auth/login', { body: { username: admin.username, password: PW }, ip: '203.0.113.11' });
    expect(step1.json.next).toBe('totp');
    expect((await send('POST', `/users/${admin.id}/password`, { cookie: ownerCookie, body: { password: 'fake-New-Password-456' } })).status).toBe(200);
    const v = await send('POST', '/auth/2fa/verify', { body: { code: await codeFor(admin.secret!) }, cookie: step1.cookie, ip: '203.0.113.11' });
    expect(v.status).toBe(401);
    expect(await count("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?1 AND stage = 'full' AND deleted_at IS NULL", admin.id)).toBe(0);
  });

  it('الـ DB نفسها بترفض جلسة بـ version قديم (سباق بين التحقق والـ commit)', async () => {
    const u = await seedUser('sales');
    await env.DB.prepare('UPDATE users SET auth_version = auth_version + 1 WHERE id = ?1').bind(u.id).run();
    const ins = (v: number) =>
      env.DB.prepare(
        `INSERT INTO user_sessions (id, user_id, token_hash, stage, expires_at, created_at, updated_at, auth_version) VALUES (?1, ?2, ?3, 'full', ?4, ?4, ?4, ?5)`,
      ).bind(ulid(), u.id, ulid(), new Date(Date.now() + 3600_000).toISOString(), v).run();
    await expect(ins(0)).rejects.toThrow(/auth_changed/);
    await ins(1);
    // مستخدم اتعطل ← مفيش جلسة جديدة حتى بالـ version الصح.
    await env.DB.prepare('UPDATE users SET active = 0 WHERE id = ?1').bind(u.id).run();
    await expect(ins(1)).rejects.toThrow(/auth_changed/);
  });

  it('جلسة قديمة بعد زيادة الـ version ← مش داخلة (حتى لو متقفلتش)', async () => {
    const u = await seedUser('sales');
    const cookie = await loginFull(u);
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(200);
    await env.DB.prepare('UPDATE users SET auth_version = auth_version + 1 WHERE id = ?1').bind(u.id).run();
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(401);
  });

  it('تغيير كلمة السر من «حسابي»: الجلسة الحالية شغالة والباقي اتقفل', async () => {
    const u = await seedUser('coordinator');
    const a = await loginFull(u, '203.0.113.20');
    const b = await loginFull(u, '203.0.113.21');
    expect((await send('POST', '/auth/password', { cookie: a, body: { current: PW, next: 'fake-New-Password-789' } })).status).toBe(200);
    expect((await send('GET', '/auth/me', { cookie: a })).status).toBe(200);
    expect((await send('GET', '/auth/me', { cookie: b })).status).toBe(401);
  });

  it('تعطيل أو تغيير الدور ← الـ version بيزيد', async () => {
    const owner = await seedUser('owner', { totp: true });
    const u = await seedUser('sales');
    const ownerCookie = await loginFull(owner);
    const before = await count('SELECT auth_version AS n FROM users WHERE id = ?1', u.id);
    const r = await send('PATCH', `/users/${u.id}`, { cookie: ownerCookie, body: { name: 'Test sales', role: 'coordinator', active: true } });
    expect(r.status).toBe(200);
    expect(await count('SELECT auth_version AS n FROM users WHERE id = ?1', u.id)).toBe(before + 1);
  });
});

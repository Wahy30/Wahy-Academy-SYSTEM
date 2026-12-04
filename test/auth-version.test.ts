// مراجعة الأمان نقطة ٦ — دخول شغال ميقدرش يطلّع جلسة بعد reset الباسورد أو إلغاء الجلسات (migration 0009).
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { base32Decode } from '../src/shared/totp';
import { codeFor, loginFull, PW, resetAuth, seedUser, send } from './support/auth-harness';
import { count } from './support/harness';

beforeEach(async () => {
  // password_reset_codes فيها FK على users ← بتمسح قبل resetAuth (بند الاستعادة ١).
  await env.DB.prepare('DELETE FROM password_reset_codes').run();
  await resetAuth();
});

describe('auth_version', () => {
  it('دخول في نص الطريق (مستني 2FA) + استرداد كود استعادة ← الكود الصح ميطلّعش جلسة', async () => {
    const owner = await seedUser('owner', { totp: true });
    const admin = await seedUser('admin', { totp: true });
    const ownerCookie = await loginFull(owner, '203.0.113.10');
    const step1 = await send('POST', '/auth/login', { body: { username: admin.username, password: PW }, ip: '203.0.113.11' });
    expect(step1.json.next).toBe('totp');
    // بند الاستعادة ١: المالك بيصدر كود والأدمن بيسترده — الاسترداد بيقتل كل الجلسات (القديمة والنصّية).
    const issued = await send('POST', `/users/${admin.id}/password-reset-code`, { cookie: ownerCookie, body: {}, ip: '203.0.113.10' });
    expect(issued.status).toBe(200);
    const redeemed = await send('POST', '/auth/password-reset/redeem', { body: { username: admin.username, code: issued.json.code, password: 'fake-New-Password-456', totp: await codeFor(admin.secret!) }, ip: '203.0.113.12' });
    expect(redeemed.status).toBe(200);
    const v = await send('POST', '/auth/2fa/verify', { body: { code: await codeFor(admin.secret!, 1) }, cookie: step1.cookie, ip: '203.0.113.11' });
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

describe('auth_version — reset بين قراءة الجلسة وقراءة المستخدم (مراجعة ChatGPT ج)', () => {
  /** DB بيعمل «reset باسورد» (version++ وقفل الجلسات) أول ما الـ 2FA يقرا المستخدم بعد الجلسة. */
  function racingDb(userId: string) {
    let fired = false;
    const real = env.DB;
    const db = Object.create(real) as D1Database;
    db.prepare = (sql: string) => {
      const stmt = real.prepare(sql);
      if (fired || !sql.startsWith('SELECT * FROM users WHERE id = ?1 AND deleted_at IS NULL AND active = 1')) return stmt;
      return Object.assign(Object.create(stmt), {
        bind: (...args: unknown[]) => {
          const bound = stmt.bind(...args);
          return Object.assign(Object.create(bound), {
            first: async () => {
              fired = true;
              const at = new Date().toISOString();
              await real.batch([
                real.prepare('UPDATE users SET auth_version = auth_version + 1 WHERE id = ?1').bind(userId),
                real.prepare('UPDATE user_sessions SET deleted_at = ?2, updated_at = ?2 WHERE user_id = ?1 AND deleted_at IS NULL').bind(userId, at),
              ]);
              return bound.first();
            },
          });
        },
      });
    };
    db.batch = real.batch.bind(real);
    return db;
  }

  it('2FA verify: reset بين القراءتين ← 401 ومفيش جلسة full', async () => {
    const admin = await seedUser('admin', { totp: true });
    const step1 = await send('POST', '/auth/login', { body: { username: admin.username, password: PW }, ip: '203.0.113.21' });
    expect(step1.json.next).toBe('totp');
    const v = await send('POST', '/auth/2fa/verify', {
      body: { code: await codeFor(admin.secret!) }, cookie: step1.cookie, ip: '203.0.113.21', envOverride: { DB: racingDb(admin.id) },
    });
    expect(v.status).toBe(401);
    expect(await count("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?1 AND deleted_at IS NULL", admin.id)).toBe(0);
  });

  it('2FA verify: الـ batch نفسه بيرفض لو الـ version اتغير بعد كل القراءات (trigger 0009 بـ version الجلسة الأصلية)', async () => {
    const admin = await seedUser('admin', { totp: true });
    const step1 = await send('POST', '/auth/login', { body: { username: admin.username, password: PW }, ip: '203.0.113.22' });
    // reset بعد كل القراءات وقبل الـ commit: بنحاكيه بـ DB بيعمل الـ bump أول ما الـ batch يبدأ.
    const real = env.DB;
    const db = Object.create(real) as D1Database;
    db.prepare = real.prepare.bind(real);
    db.batch = async (stmts) => {
      await real.prepare('UPDATE users SET auth_version = auth_version + 1 WHERE id = ?1').bind(admin.id).run();
      return real.batch(stmts);
    };
    const v = await send('POST', '/auth/2fa/verify', {
      body: { code: await codeFor(admin.secret!) }, cookie: step1.cookie, ip: '203.0.113.22', envOverride: { DB: db },
    });
    expect(v.status).toBe(401);
    expect(await count("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?1 AND stage = 'full' AND deleted_at IS NULL", admin.id)).toBe(0);
  });

  it('تفعيل 2FA (mfa_enroll): reset بين القراءتين ← 401 ومفيش جلسة', async () => {
    const admin = await seedUser('admin');
    const step1 = await send('POST', '/auth/login', { body: { username: admin.username, password: PW }, ip: '203.0.113.23' });
    expect(step1.json.next).toBe('enroll');
    const st = await send('POST', '/auth/2fa/enroll', { cookie: step1.cookie, ip: '203.0.113.23' });
    expect(st.status).toBe(200);
    const r = await send('POST', '/auth/2fa/enroll/confirm', {
      body: { code: await codeFor(base32Decode(st.json.secret)) }, cookie: step1.cookie, ip: '203.0.113.23', envOverride: { DB: racingDb(admin.id) },
    });
    expect(r.status).toBe(401);
    expect(await count("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?1 AND deleted_at IS NULL", admin.id)).toBe(0);
  });
});

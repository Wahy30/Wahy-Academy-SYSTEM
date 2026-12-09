// مهمة ٢ — معيار التمام: المالك والإدارة ميدخلوش من غير 2FA · rate limit بيوقف بعد ٥ محاولات غلط.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { base32Decode } from '../src/shared/totp';
import { sha256Hex } from '../src/shared/crypto';
import { ulid } from '../src/shared/ulid';
import { codeFor, loginFull, PW, resetAuth, seedUser, send, wrongCode } from './support/auth-harness';
import { count } from './support/harness';
import { IP_RATE_LIMIT, RATE_LIMIT, ipKey } from '../src/modules/core/auth';

beforeEach(resetAuth);

/** ٩ ديسمبر ٢٠٢٦: زرع دلو الـIP مباشرة عشان التست ما يستهلكش ٥٠ هاش PBKDF2. */
const ipBucketKey = (ip: string) => ipKey(new Request('https://test.local/api/auth/login', { headers: { 'CF-Connecting-IP': ip } }));
async function seedIpBucket(ip: string, failCount: number) {
  const at = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO login_attempts (id, key_hash, fail_count, first_fail_at, locked_until, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, NULL, ?4, 'system', ?4)`,
  ).bind(ulid(), await ipBucketKey(ip), failCount, at).run();
}
const ipFailCount = async (ip: string) =>
  (await env.DB.prepare('SELECT fail_count FROM login_attempts WHERE key_hash = ?1').bind(await ipBucketKey(ip)).first<{ fail_count: number }>())?.fail_count ?? 0;

describe('الدخول — الكوكي والجلسة', () => {
  it('مدرس (2FA اختياري ومش مفعل) بيدخل بكلمة السر بس، والكوكي HttpOnly + Secure + SameSite=Lax + __Host-', async () => {
    const u = await seedUser('teacher');
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW } });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ next: 'done' });
    expect(r.setCookie).toMatch(/^__Host-wahy_session=[^;]+; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
    const me = await send('GET', '/auth/me', { cookie: r.cookie });
    expect(me.status).toBe(200);
    expect(me.json.user).toMatchObject({ username: u.username, role: 'teacher', totp_enabled: false });
    expect(me.json.user.password_hash).toBeUndefined();
  });

  it('التوكن مش متخزن في D1 — الـ hash بس', async () => {
    const u = await seedUser('sales');
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW } });
    const token = r.cookie!.split('=')[1]!;
    expect(await count('SELECT COUNT(*) AS n FROM user_sessions WHERE token_hash = ?1', token)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM user_sessions WHERE token_hash = ?1', await sha256Hex(token))).toBe(1);
  });

  it('يوزر مش موجود وكلمة سر غلط ← نفس الرد بالظبط (مفيش كشف للأسماء)', async () => {
    const u = await seedUser('sales');
    const a = await send('POST', '/auth/login', { body: { username: u.username, password: 'wrong-password-1' }, ip: '198.51.100.1' });
    const b = await send('POST', '/auth/login', { body: { username: 'nobody_here', password: 'wrong-password-1' }, ip: '198.51.100.2' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.json).toEqual(b.json);
  });

  it('مستخدم متعطل ميدخلش', async () => {
    const u = await seedUser('sales', { active: false });
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW } })).status).toBe(401);
  });

  it('الخروج بيقفل الجلسة', async () => {
    const u = await seedUser('coordinator');
    const cookie = await loginFull(u);
    const out = await send('POST', '/auth/logout', { cookie });
    expect(out.status).toBe(200);
    expect(out.setCookie).toMatch(/Max-Age=0/);
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(401);
  });

  it('الـ CSRF شغال على الدخول: من غير Origin أو من أصل تاني ← 403', async () => {
    const u = await seedUser('sales');
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, origin: null })).status).toBe(403);
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, origin: 'https://evil.example' })).status).toBe(403);
  });
});

describe('2FA — إجباري للمالك والإدارة', () => {
  it('إدارة عندها TOTP: بعد كلمة السر الجلسة نص طريق ومتفتحش أي route لحد الكود', async () => {
    const u = await seedUser('admin', { totp: true });
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW } });
    expect(r.json).toEqual({ next: 'totp' });
    expect((await send('GET', '/auth/me', { cookie: r.cookie })).status).toBe(401);
    expect((await send('POST', '/system/health-check', { cookie: r.cookie })).status).toBe(401);

    expect((await send('POST', '/auth/2fa/verify', { body: { code: await wrongCode(u.secret!) }, cookie: r.cookie })).status).toBe(401);
    const v = await send('POST', '/auth/2fa/verify', { body: { code: await codeFor(u.secret!) }, cookie: r.cookie });
    expect(v.status).toBe(200);
    expect(v.cookie).not.toBe(r.cookie); // توكن جديد بعد 2FA
    expect((await send('GET', '/auth/me', { cookie: r.cookie })).status).toBe(401); // القديم اتقفل
    expect((await send('POST', '/system/health-check', { cookie: v.cookie })).status).toBe(200);
  });

  it('نفس الكود ميتقبلش مرتين (replay)', async () => {
    const u = await seedUser('owner', { totp: true });
    const code = await codeFor(u.secret!);
    const a = await send('POST', '/auth/login', { body: { username: u.username, password: PW } });
    expect((await send('POST', '/auth/2fa/verify', { body: { code }, cookie: a.cookie })).status).toBe(200);
    const b = await send('POST', '/auth/login', { body: { username: u.username, password: PW } });
    expect((await send('POST', '/auth/2fa/verify', { body: { code }, cookie: b.cookie })).status).toBe(401);
  });

  it('طلبين متوازيين بنفس الكود ← واحد بس يعدي، والتاني 401 عادي (مراجعة #3 نقطة ٢)', async () => {
    const u = await seedUser('admin', { totp: true });
    const a = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.210' });
    const b = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.211' });
    const code = await codeFor(u.secret!);
    const sessionsBefore = await count("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?1 AND stage = 'full'", u.id);
    const auditBefore = await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'user_sessions' AND action = 'create'");
    const [ra, rb] = await Promise.all([
      send('POST', '/auth/2fa/verify', { body: { code }, cookie: a.cookie, ip: '192.0.2.210' }),
      send('POST', '/auth/2fa/verify', { body: { code }, cookie: b.cookie, ip: '192.0.2.211' }),
    ]);
    expect([ra.status, rb.status].sort()).toEqual([200, 401]);
    const loser = ra.status === 401 ? ra : rb;
    // ٩ ديسمبر ٢٠٢٦: إعادة استخدام نفس كود TOTP ليها سببها الخاص (`totp_code_used`) مش `invalid_code` العام.
    expect(loser.json).toMatchObject({ error: { code: 'unauthorized', reason: 'totp_code_used' } });
    expect(loser.cookie).toBeNull();
    // جلسة full واحدة بس، وسطر audit واحد للجلسة (الـ batch الخسران اترفض كله)
    expect(await count("SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?1 AND stage = 'full'", u.id)).toBe(sessionsBefore + 1);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'user_sessions' AND action = 'create'")).toBe(auditBefore + 1);
  });

  it('الـ trigger بيرفض أي رجوع لخطوة أقدم أو نفسها، وبيسمح بـ NULL (إعادة الضبط)', async () => {
    const u = await seedUser('admin', { totp: true });
    await env.DB.prepare('UPDATE users SET totp_last_step = 100 WHERE id = ?1').bind(u.id).run();
    await expect(env.DB.prepare('UPDATE users SET totp_last_step = 100 WHERE id = ?1').bind(u.id).run()).rejects.toThrow(/totp_replay/);
    await expect(env.DB.prepare('UPDATE users SET totp_last_step = 99 WHERE id = ?1').bind(u.id).run()).rejects.toThrow(/totp_replay/);
    await env.DB.prepare('UPDATE users SET totp_last_step = 101 WHERE id = ?1').bind(u.id).run();
    await env.DB.prepare('UPDATE users SET totp_last_step = NULL WHERE id = ?1').bind(u.id).run();
  });

  it('مالك من غير TOTP: لازم يفعّله الأول — ومن غيره مفيش دخول', async () => {
    const u = await seedUser('owner');
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW } });
    expect(r.json).toEqual({ next: 'enroll' });
    expect((await send('GET', '/users', { cookie: r.cookie })).status).toBe(401);

    const start = await send('POST', '/auth/2fa/enroll', { cookie: r.cookie });
    expect(start.status).toBe(200);
    expect(start.json.uri).toMatch(/^otpauth:\/\/totp\//);
    const secret = base32Decode(start.json.secret);

    // السر متخزن مشفر بس — مش بنص صريح
    const row = await env.DB.prepare('SELECT totp_pending_enc FROM users WHERE id = ?1').bind(u.id).first<{ totp_pending_enc: string }>();
    expect(row!.totp_pending_enc).toMatch(/^v1\./);
    expect(row!.totp_pending_enc).not.toContain(start.json.secret);

    expect((await send('POST', '/auth/2fa/enroll/confirm', { body: { code: '000000' === (await codeFor(secret)) ? '111111' : '000000' }, cookie: r.cookie })).status).toBe(401);
    const ok = await send('POST', '/auth/2fa/enroll/confirm', { body: { code: await codeFor(secret) }, cookie: r.cookie });
    expect(ok.status).toBe(200);
    expect((await send('GET', '/users', { cookie: ok.cookie })).status).toBe(200);
    const after = await env.DB.prepare('SELECT totp_secret_enc, totp_pending_enc FROM users WHERE id = ?1').bind(u.id).first<{ totp_secret_enc: string; totp_pending_enc: null }>();
    expect(after!.totp_secret_enc).toMatch(/^v1\./);
    expect(after!.totp_pending_enc).toBeNull();
  });

  it('جلسة full لمالك/إدارة من غير mfa_at ← مرفوضة (دفاع إضافي)', async () => {
    const u = await seedUser('admin', { totp: true });
    const token = 'fake-session-token-for-test';
    const at = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO user_sessions (id, user_id, token_hash, stage, mfa_at, expires_at, created_at, updated_at) VALUES (?1, ?2, ?3, 'full', NULL, ?4, ?5, ?5)`,
    )
      .bind(ulid(), u.id, await sha256Hex(token), new Date(Date.now() + 3600e3).toISOString(), at)
      .run();
    expect((await send('GET', '/auth/me', { cookie: `__Host-wahy_session=${token}` })).status).toBe(401);
  });

  it('لو مفتاح التشفير مش متظبط ← المالك ميدخلش خالص (fail closed)', async () => {
    const u = await seedUser('owner', { totp: true });
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, envOverride: { TOTP_ENC_KEY: undefined } });
    expect(r.status).toBe(500);
    expect(r.cookie).toBeNull();
  });

  it('2FA اختياري لباقي الأدوار: لو اتفعل بيتطلب بعد كده', async () => {
    const u = await seedUser('marketing');
    const cookie = await loginFull(u);
    const start = await send('POST', '/auth/2fa/enroll', { cookie });
    const secret = base32Decode(start.json.secret);
    expect((await send('POST', '/auth/2fa/enroll/confirm', { body: { code: await codeFor(secret) }, cookie })).status).toBe(200);
    expect((await send('GET', '/auth/me', { cookie })).status).toBe(200); // الجلسة الحالية فضلت
    const again = await send('POST', '/auth/login', { body: { username: u.username, password: PW } });
    expect(again.json).toEqual({ next: 'totp' });
  });
});

// قرار 7 ديسمبر 2026: القفل على الحساب ١٠ محاولات/١٥ دقيقة، والـIP حاجز منفصل ٥٠/٥ دقايق (كان الاتنين ٥/٥).
describe('rate limit — الحساب بيتقفل بعد محاولات غلط، والشبكة بعد حد أعلى بكتير', () => {
  it('كلمات سر غلط لحد حد الحساب ← اللي بعدها مقفولة (429) حتى بكلمة السر الصح', async () => {
    const u = await seedUser('sales');
    for (let i = 0; i < RATE_LIMIT.maxFails; i++) {
      // كل محاولة من IP مختلف — القفل على اليوزر نفسه
      expect((await send('POST', '/auth/login', { body: { username: u.username, password: `wrong-${i}-xxxxx` }, ip: `192.0.2.${10 + i}` })).status).toBe(401);
    }
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.99' });
    expect(r.status).toBe(429);
    expect(r.json).toMatchObject({ error: { code: 'rate_limited' } });
    expect(r.cookie).toBeNull();
  });

  // ٩ ديسمبر ٢٠٢٦: كان لوب ٥٠ محاولة HTTP — ٥٠ هاش PBKDF2. على رانر مشغول ده عدّى ١٥ ثانية
  // (job 148212971464: أول طلب ١٠:٠٩:٢٧٫٨٥، الحجب ١٠:٠٩:٤٤٫٧٨) والتست وقع timeout مش غلط.
  // الدلو بيتزرع على ٤٩ (حد العتبة −١) والمسار الكامل بيفضل مغطى بثلاث طلبات.
  it('محاولات غلط كتير من نفس الـ IP على يوزرات مختلفة ← الـ IP يتقفل (وحد الحساب مايتأثرش)', async () => {
    const other = await seedUser('sales');
    // المحاولة رقم ٥٠ (٤٩ مزروعة + واحدة غلط) بتعدّي وبتفشل 401 — الحد لسه ما اتعداش.
    await seedIpBucket('192.0.2.50', IP_RATE_LIMIT.maxFails - 1);
    expect((await send('POST', '/auth/login', { body: { username: 'ghost_tail', password: 'wrong-password-x' }, ip: '192.0.2.50' })).status).toBe(401);
    expect(await ipFailCount('192.0.2.50')).toBe(IP_RATE_LIMIT.maxFails);
    // اللي بعدها مقفولة على الشبكة، حتى بكلمة سر صح.
    const blocked = await send('POST', '/auth/login', { body: { username: other.username, password: PW }, ip: '192.0.2.50' });
    expect(blocked.status).toBe(429);
    expect(blocked.json).toMatchObject({ error: { code: 'rate_limited', reason: 'too_many_attempts' } });
    expect(blocked.cookie).toBeNull();
    // ونفس الحساب من شبكة تانية بيدخل: القفل على الشبكة مش على الحساب.
    expect((await send('POST', '/auth/login', { body: { username: other.username, password: PW }, ip: '192.0.2.51' })).status).toBe(200);
  });

  // ٩ ديسمبر ٢٠٢٦: «العدّاد بيزيد مع كل محاولة» من غير ٥٠ هاش — ٣ محاولات وقراءة العداد من الدي بي.
  it('كل محاولة غلط بتزيد عدّاد الـ IP بواحد، والـ IP التاني مايتأثرش', async () => {
    const other = await seedUser('sales');
    for (let i = 0; i < 3; i++) {
      expect((await send('POST', '/auth/login', { body: { username: `ghost_inc_${i}`, password: 'wrong-password-x' }, ip: '192.0.2.70' })).status).toBe(401);
      expect(await ipFailCount('192.0.2.70')).toBe(i + 1);
    }
    expect(await ipFailCount('192.0.2.71')).toBe(0);
    expect((await send('POST', '/auth/login', { body: { username: other.username, password: PW }, ip: '192.0.2.71' })).status).toBe(200);
  });

  it('٤ غلط وبعدين صح ← العداد بيتصفر', async () => {
    const u = await seedUser('sales');
    for (let i = 0; i < 4; i++) await send('POST', '/auth/login', { body: { username: u.username, password: 'wrong-password-x' }, ip: `192.0.2.${60 + i}` });
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.70' })).status).toBe(200);
    for (let i = 0; i < 4; i++) await send('POST', '/auth/login', { body: { username: u.username, password: 'wrong-password-x' }, ip: `192.0.2.${80 + i}` });
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.90' })).status).toBe(200);
  });

  it('أكواد 2FA غلط لحد حد الحساب ← مقفول', async () => {
    const u = await seedUser('admin', { totp: true });
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.120' });
    for (let i = 0; i < RATE_LIMIT.maxFails; i++) {
      expect((await send('POST', '/auth/2fa/verify', { body: { code: await wrongCode(u.secret!) }, cookie: r.cookie, ip: `192.0.2.${121 + i}` })).status).toBe(401);
    }
    const last = await send('POST', '/auth/2fa/verify', { body: { code: await codeFor(u.secret!) }, cookie: r.cookie, ip: '192.0.2.130' });
    expect(last.status).toBe(429);
  });

  it('القفل بيخلص بعد مدته', async () => {
    const u = await seedUser('sales');
    for (let i = 0; i < RATE_LIMIT.maxFails; i++) await send('POST', '/auth/login', { body: { username: u.username, password: 'wrong-password-x' }, ip: `192.0.2.${140 + i}` });
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.150' })).status).toBe(429);
    const past = new Date(Date.now() - 20 * 60e3).toISOString();
    await env.DB.prepare('UPDATE login_attempts SET locked_until = ?1, first_fail_at = ?1').bind(past).run();
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.150' })).status).toBe(200);
  });

  it('تغيير كلمة السر من «حسابي»: ٥ محاولات غلط للحالية ← مقفول، والقفل بيمنع الدخول كمان (مراجعة #3 نقطة ١)', async () => {
    const u = await seedUser('sales');
    const cookie = await loginFull(u, '192.0.2.220');
    for (let i = 0; i < RATE_LIMIT.maxFails; i++) {
      expect((await send('POST', '/auth/password', { cookie, body: { current: `wrong-${i}-xxxxx`, next: 'New-Fake-Pass-22' }, ip: `192.0.2.${221 + i}` })).status).toBe(400);
    }
    const locked = await send('POST', '/auth/password', { cookie, body: { current: PW, next: 'New-Fake-Pass-22' }, ip: '192.0.2.230' });
    expect(locked.status).toBe(429);
    expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.231' })).status).toBe(429);
    // كلمة السر متغيرتش
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'users' AND entity_id = ?1 AND action = 'password_change'", u.id)).toBe(0);
  });

  it('مفيش username ولا IP بنص صريح في login_attempts', async () => {
    await send('POST', '/auth/login', { body: { username: 'visible_name', password: 'wrong-password-x' }, ip: '192.0.2.200' });
    expect(await count("SELECT COUNT(*) AS n FROM login_attempts WHERE key_hash LIKE '%visible_name%' OR key_hash LIKE '%192.0.2.200%'")).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM login_attempts')).toBe(2);
  });
});

describe('مفيش أسرار في audit_log', () => {
  it('كلمة السر والكود والتوكن والسر مش موجودين في أي سطر audit', async () => {
    const u = await seedUser('owner');
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW } });
    const start = await send('POST', '/auth/2fa/enroll', { cookie: r.cookie });
    const code = await codeFor(base32Decode(start.json.secret));
    const ok = await send('POST', '/auth/2fa/enroll/confirm', { body: { code }, cookie: r.cookie });
    await send('POST', '/auth/login', { body: { username: u.username, password: 'Wrong-Secret-Pass' } });
    const { results } = await env.DB.prepare('SELECT before_json, after_json FROM audit_log').all<{ before_json: string | null; after_json: string | null }>();
    const blob = results.map((x) => `${x.before_json} ${x.after_json}`).join('\n');
    for (const s of [PW, 'Wrong-Secret-Pass', start.json.secret, r.cookie!.split('=')[1]!, ok.cookie!.split('=')[1]!]) expect(blob).not.toContain(s);
    expect(blob).not.toMatch(new RegExp(`"${code}"`));
  });
});

describe('service tokens (Bearer)', () => {
  it('توكن فعال بصلاحياته بس، وتوكن غلط ← 401', async () => {
    const token = 'fake-service-token-for-tests';
    const at = new Date().toISOString();
    await env.DB.prepare(`INSERT INTO api_tokens (id, name, token_hash, scopes, active, created_at, updated_at) VALUES (?1, 'test', ?2, ?3, 1, ?4, ?4)`)
      .bind(ulid(), await sha256Hex(token), JSON.stringify(['system.health', 'not.a.permission']), at)
      .run();
    expect((await send('POST', '/system/health-check', { bearer: token, origin: null })).status).toBe(200);
    expect((await send('GET', '/users', { bearer: token })).status).toBe(403);
    expect((await send('GET', '/users', { bearer: 'nope' })).status).toBe(401);
  });
});

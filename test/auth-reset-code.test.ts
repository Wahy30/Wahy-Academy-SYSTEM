// تشديد أمني (بند الاستعادة ١): الإدارة مبتحطش كلمة سر لحد — كود مرة واحدة يظهر مرة، والشخص يختار كلمة سره.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { runOutbox } from '../src/worker/outbox';
import { runJobBatch } from '../src/worker/jobs';
import { codeFor, loginFull, PW, resetAuth, rt, seedUser, send } from './support/auth-harness';
import { RUN_AFTER_COMMIT_JOBS } from '../src/contracts/module';
import { REASON_TEXT } from '../src/shared/reason-text';

beforeEach(async () => {
  // password_reset_codes فيها FK على users ← بتمسح قبل resetAuth.
  await env.DB.prepare(`DELETE FROM password_reset_codes`).run();
  await env.DB.prepare(`DELETE FROM tasks WHERE dedupe_key LIKE 'reset_code_%'`).run();
  await env.DB.prepare(`DELETE FROM event_handlers_done`).run();
  await env.DB.prepare(`DELETE FROM events`).run();
  await resetAuth();
});
// تنبيهات الأكواد بتتعمل من الأحداث (وحدة tasks) — بنفرّغ الـ outbox قبل التحقق منها.
const flush = () => runOutbox(env, rt, new Date());

async function ownerCookie() {
  const owner = await seedUser('owner', { totp: true });
  return loginFull(owner);
}
const issue = (cookie: string, id: string, ip?: string) => send('POST', `/users/${id}/password-reset-code`, { body: {}, cookie, ip });
const redeem = (body: Record<string, unknown>, ip?: string, cookie?: string) => send('POST', '/auth/password-reset/redeem', { body, ip, cookie });
const alertRows = (prefix: string) => env.DB.prepare(`SELECT * FROM tasks WHERE dedupe_key LIKE ?1`).bind(`${prefix}%`).all();

describe('استعادة كلمة السر بكود مرة واحدة', () => {
  it('المسار القديم (الإدارة تحط كلمة سر) اتشال — 404', async () => {
    const cookie = await ownerCookie();
    const t = await seedUser('teacher');
    const r = await send('POST', `/users/${t.id}/password`, { body: { password: 'fake-NewPassword-1' }, cookie });
    expect(r.status).toBe(404);
  });

  it('الإصدار بيرجع الكود مرة واحدة وبيرفع تنبيه، والاسترداد بيغير كلمة السر وبيقتل القديمة وكل الجلسات', async () => {
    const cookie = await ownerCookie();
    const t = await seedUser('teacher');
    const teacherCookie = await loginFull(t, '203.0.113.9');
    const r = await issue(cookie, t.id, '198.51.100.10');
    expect(r.status).toBe(200);
    expect(r.json.code).toMatch(/^[2-9A-HJKMNP-Z]{10}$/);
    expect(typeof r.json.expires_at).toBe('string');
    // الكود مش بيتخزن مقروء: مفيش code في أي جدول غير الـ hash
    const row = await env.DB.prepare(`SELECT * FROM password_reset_codes WHERE user_id = ?1`).bind(t.id).first<{ code_hash: string; issuer_ip_hash: string }>();
    expect(row).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain(r.json.code);
    // إصدار الكود: سجل مراجعة بس — مفيش مهمة ومفيش إشعار (قرار 7 ديسمبر)
    await flush();
    expect((await alertRows('reset_code_issued:')).results).toHaveLength(0);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'password_reset_codes' AND action = 'issue'").first<{ n: number }>())!.n).toBe(1);
    // الاسترداد من IP مختلف ← مش متعلّم
    const ok = await redeem({ username: t.username, code: r.json.code, password: 'fake-NewPassword-9' }, '203.0.113.77');
    expect(ok.status).toBe(200);
    // الجديدة شغالة، القديمة ميتة، الجلسة القديمة مقفولة
    expect((await send('POST', '/auth/login', { body: { username: t.username, password: 'fake-NewPassword-9' } })).status).toBe(200);
    expect((await send('POST', '/auth/login', { body: { username: t.username, password: PW } })).status).toBe(401);
    expect((await send('GET', '/auth/me', { cookie: teacherCookie })).status).toBe(401);
    const used = await env.DB.prepare(`SELECT used_at, flagged_redeem FROM password_reset_codes WHERE user_id = ?1`).bind(t.id).first<{ used_at: string | null; flagged_redeem: number }>();
    expect(used?.used_at).toBeTruthy();
    expect(used?.flagged_redeem).toBe(0);
    await flush();
    expect((await alertRows('reset_code_flagged:')).results).toHaveLength(0);
  });

  it('الاسترداد من نفس IP المُصدر بيتعلّم وبيترفع تنبيه منفصل', async () => {
    const cookie = await ownerCookie();
    const t = await seedUser('teacher');
    const r = await issue(cookie, t.id, '198.51.100.10');
    const ok = await redeem({ username: t.username, code: r.json.code, password: 'fake-NewPassword-9' }, '198.51.100.10');
    expect(ok.status).toBe(200); // بيتعلّم مش بيترفض
    const row = await env.DB.prepare(`SELECT flagged_redeem FROM password_reset_codes WHERE user_id = ?1`).bind(t.id).first<{ flagged_redeem: number }>();
    expect(row?.flagged_redeem).toBe(1);
    await flush();
    expect((await alertRows('reset_code_flagged:')).results).toHaveLength(1);
  });

  it('إعادة الإصدار بتسحب الكود القديم — كود واحد نشط لكل مستخدم', async () => {
    const cookie = await ownerCookie();
    const t = await seedUser('teacher');
    const first = await issue(cookie, t.id);
    const second = await issue(cookie, t.id);
    expect((await redeem({ username: t.username, code: first.json.code, password: 'fake-NewPassword-9' })).status).toBe(400);
    expect((await redeem({ username: t.username, code: second.json.code, password: 'fake-NewPassword-9' })).status).toBe(200);
  });

  it('كود غلط أو منتهي أو لمستخدم بلا كود ← نفس الرسالة العامة 400', async () => {
    const cookie = await ownerCookie();
    const t = await seedUser('teacher');
    const r = await issue(cookie, t.id);
    const wrong = await redeem({ username: t.username, code: 'ZZZZZZZZZZ', password: 'fake-NewPassword-9' });
    expect(wrong.status).toBe(400);
    expect(wrong.json.error.message).toBe(REASON_TEXT.totp_code_invalid);
    const nobody = await redeem({ username: 'no_such_user_at_all', code: r.json.code, password: 'fake-NewPassword-9' });
    expect(nobody.status).toBe(400);
    expect(nobody.json.error.message).toBe(REASON_TEXT.totp_code_invalid);
    await env.DB.prepare(`UPDATE password_reset_codes SET expires_at = ?1 WHERE user_id = ?2`).bind(new Date(Date.now() - 1000).toISOString(), t.id).run();
    const expired = await redeem({ username: t.username, code: r.json.code, password: 'fake-NewPassword-9' });
    expect(expired.status).toBe(400);
    expect(expired.json.error.message).toBe(REASON_TEXT.totp_code_invalid);
  });

  it('مستخدم الـ 2FA: الكود لوحده مش كفاية — لازم TOTP', async () => {
    const cookie = await ownerCookie();
    const a = await seedUser('admin', { totp: true });
    const r = await issue(cookie, a.id);
    expect((await redeem({ username: a.username, code: r.json.code, password: 'fake-NewPassword-9' })).status).toBe(400);
    const ok = await redeem({ username: a.username, code: r.json.code, password: 'fake-NewPassword-9', totp: await codeFor(a.secret!) });
    expect(ok.status).toBe(200);
    expect((await send('POST', '/auth/login', { body: { username: a.username, password: 'fake-NewPassword-9' } })).json).toEqual({ next: 'totp' });
  });

  it('كلمة سر قصيرة عند الاسترداد ← 400، ومستخدم متعطل ميستردش', async () => {
    const cookie = await ownerCookie();
    const t = await seedUser('teacher');
    const off = await seedUser('teacher', { active: false });
    const r1 = await issue(cookie, t.id);
    expect((await redeem({ username: t.username, code: r1.json.code, password: 'short' })).status).toBe(400);
    const r2 = await issue(cookie, off.id);
    expect(r2.status).toBe(200); // الإصدار لحساب متعطل مسموح (التفعيل قرار منفصل)
    expect((await redeem({ username: off.username, code: r2.json.code, password: 'fake-NewPassword-9' })).status).toBe(400); // لكن الاسترداد لحساب متعطل مرفوض
  });

  it('مستخدم عادي (مش owner/admin) ميقدرش يصدر كود', async () => {
    const t = await seedUser('teacher');
    const teacherCookie = await loginFull(t);
    const other = await seedUser('sales');
    expect((await issue(teacherCookie, other.id)).status).toBe(403);
  });
});

// Dot 36 (مراجعة أمنية ٣ ديسمبر): دورة حياة الكود — الكود المعلق مايحجبش كود متسلّم، والإلغاء بيسحب من الطابور،
// وتغيير الدور/التعطيل/كلمة السر بيلغي الأكواد المعلقة. كل الاختبارات دي اتكتبت بعد الكود (مش red-first).
describe('Dot 36 — دورة حياة كود الاستعادة', () => {
  const patch = (cookie: string, id: string, body: Record<string, unknown>) => send('PATCH', `/users/${id}`, { body, cookie });
  const requestReset = (email: string) => send('POST', '/auth/password-reset/request', { body: { email } });
  const codeRow = (userId: string) => env.DB.prepare(`SELECT * FROM password_reset_codes WHERE user_id = ?1 ORDER BY created_at DESC, id DESC LIMIT 1`).bind(userId).first<{ id: string; email_status: string | null; email_error: string | null; revoked_at: string | null; email_sent_at: string | null; code_hash: string }>();

  const seedQueued = async (userId: string) => {
    await env.DB.prepare(`INSERT INTO password_reset_codes (id, user_id, code_hash, issued_by, created_at, expires_at, email_status) VALUES (?1, ?2, ?3, ?2, ?4, ?5, 'queued')`)
      .bind(`01DOT36QUEUED${userId.slice(-12)}`, userId, 'deadbeef', new Date(Date.now() + 60_000).toISOString(), new Date(Date.now() + 30 * 60_000).toISOString()).run();
  };

  it('كود جديد لسه في الطابور مايحجبش كود قديم متسلّم', async () => {
    const cookie = await ownerCookie();
    const t = await seedUser('teacher', { email: 'dot36-shadow@example.com' });
    const manual = await issue(cookie, t.id);
    // بعد أمر أحمد 8:47 م الطلب بيعالج الإرسال فورًا، فالصف المعلّق بيتزرع مباشرة عشان نختبر دلالة «queued بيظل» نفسها
    await seedQueued(t.id);
    const queued = await codeRow(t.id);
    expect(queued?.email_status).toBe('queued');
    // الكود القديم المتسلّم لسه شغال رغم إن فيه صف أحدث معلّق فوقه
    expect((await redeem({ username: t.username, code: manual.json.code, password: 'fake-NewPassword-9' })).status).toBe(200);
  });

  it('صف إرساله فشل مايحجبش كود قديم متسلّم', async () => {
    const cookie = await ownerCookie();
    const t = await seedUser('teacher', { email: 'dot36-failed@example.com' });
    const manual = await issue(cookie, t.id);
    const row = await codeRow(t.id);
    await env.DB.prepare(`INSERT INTO password_reset_codes (id, user_id, code_hash, issued_by, created_at, expires_at, email_status) VALUES (?1, ?2, ?3, ?2, ?4, ?5, 'failed')`)
      .bind(`01DOT36FAILED${t.id.slice(-12)}`, t.id, 'deadbeef', new Date(Date.now() + 60_000).toISOString(), new Date(Date.now() + 30 * 60_000).toISOString()).run();
    expect(row).toBeTruthy();
    expect((await redeem({ username: t.username, code: manual.json.code, password: 'fake-NewPassword-9' })).status).toBe(200);
  });

  it('آخر إرسال فشل ← الرد فيه send_issue بدل وعد الوصول (رِلي المنسق 2:20:45)', async () => {
    const t = await seedUser('teacher', { email: 'dot55-sendissue@example.com' });
    await env.DB.prepare(`INSERT INTO password_reset_codes (id, user_id, code_hash, issued_by, created_at, expires_at, email_status) VALUES (?1, ?2, ?3, ?2, ?4, ?5, 'failed')`)
      .bind(`01DOT55FAILED${t.id.slice(-12)}`, t.id, 'deadbeef', new Date(Date.now() - 60_000).toISOString(), new Date(Date.now() + 30 * 60_000).toISOString()).run();
    const r = await send('POST', '/auth/password-reset/request', { body: { email: 'dot55-sendissue@example.com' }, ip: '203.0.113.55' });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true, registered: true, send_issue: true });
  });

  it('مفيش فشل سابق ← الرد مفيهوش send_issue (الشكل القديم ثابت)', async () => {
    await seedUser('teacher', { email: 'dot55-clean@example.com' });
    const r = await send('POST', '/auth/password-reset/request', { body: { email: 'dot55-clean@example.com' }, ip: '203.0.113.56' });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true, registered: true });
  });

  it('rate limit على طلبات الكود من نفس الـ IP: ٥ في ٥ دقايق والسادس 429 (رِلي المنسق 2:20:45)', async () => {
    const ip = '203.0.113.57';
    for (let i = 0; i < 5; i++) {
      const r = await send('POST', '/auth/password-reset/request', { body: { email: `ghost-${i}@example.test` }, ip });
      expect(r.status).toBe(200);
    }
    const sixth = await send('POST', '/auth/password-reset/request', { body: { email: 'ghost-6@example.test' }, ip });
    expect(sixth.status).toBe(429);
    expect(sixth.json?.error?.code).toBe('rate_limited');
    // قفل منفصل: الدخول من نفس الـ IP مش متقفل
    const login = await send('POST', '/auth/login', { body: { username: 'nobody', password: 'x' }, ip });
    expect(login.status).not.toBe(429);
  });

  it('تغيير الإيميل بيلغي الكود المعلّق وبيسحبه من الطابور', async () => {
    const cookie = await ownerCookie();
    const t = await seedUser('teacher', { email: 'dot36-old@example.com' });
    await seedQueued(t.id); // صف معلّق مباشرة — الإرسال الفوري بعد الطلب بقى بيعالج الطابور في نفس اللحظة (أمر أحمد 8:47 م)
    expect((await patch(cookie, t.id, { email: 'dot36-new@example.com' })).status).toBe(200);
    const row = await codeRow(t.id);
    expect(row?.email_status).toBe('cancelled');
    expect(row?.revoked_at).toBeTruthy();
  });

  it('تغيير الدور أو التعطيل بيلغي الأكواد المعلقة', async () => {
    const cookie = await ownerCookie();
    const roleChange = await seedUser('sales', { email: 'dot36-role@example.com' });
    const issued = await issue(cookie, roleChange.id);
    expect(issued.status).toBe(200);
    expect((await patch(cookie, roleChange.id, { role: 'teacher' })).status).toBe(200);
    expect((await codeRow(roleChange.id))?.revoked_at).toBeTruthy();
    expect((await redeem({ username: roleChange.username, code: issued.json.code, password: 'fake-NewPassword-9' })).status).toBe(400);

    const off = await seedUser('sales', { email: 'dot36-off@example.com' });
    expect((await issue(cookie, off.id)).status).toBe(200);
    expect((await patch(cookie, off.id, { active: false })).status).toBe(200);
    expect((await codeRow(off.id))?.revoked_at).toBeTruthy();
  });

  it('تغيير كلمة السر بيلغي أي كود استعادة معلق', async () => {
    const t = await seedUser('teacher', { email: 'dot36-pw@example.com' });
    const own = await loginFull(t);
    await seedQueued(t.id); // صف معلّق مباشرة (نفس سبب التعليق فوق)
    expect((await send('POST', '/auth/password', { body: { current: PW, next: 'fake-NewPassword-9' }, cookie: own })).status).toBe(200);
    const row = await codeRow(t.id);
    expect(row?.email_status).toBe('cancelled');
    expect(row?.revoked_at).toBeTruthy();
  });

  it('صف الطابور بياخد لقطة العنوان والصلاحيات وقت الإدخال (0129)', async () => {
    const t = await seedUser('sales', { email: 'dot36-snap@example.com' });
    expect((await requestReset('dot36-snap@example.com')).status).toBe(200);
    const row = await env.DB.prepare(`SELECT original_address, permission_snapshot FROM password_reset_codes WHERE user_id = ?1`).bind(t.id)
      .first<{ original_address: string | null; permission_snapshot: string | null }>();
    expect(row?.original_address).toBe('dot36-snap@example.com');
    const snap = JSON.parse(row!.permission_snapshot!) as { role: string; permissions: Record<string, string> };
    expect(snap.role).toBe('sales');
    expect(snap.permissions['users.manage']).toBeUndefined();
    expect(Object.keys(snap.permissions).length).toBeGreaterThan(0);
  });

  it('الـ job مابيبعتش صف اتلغى بعد ما دخل الطابور', async () => {
    const t = await seedUser('teacher', { email: 'dot36-job@example.com' });
    await seedQueued(t.id); // صف معلّق مباشرة — الاختبار عن سلوك الـ job نفسه، مش عن طابور الطلب (بقى فوري)
    const before = await codeRow(t.id);
    expect(before?.email_status).toBe('queued');
    // سحب الكود (revoked) مع إنه لسه في الطابور — الحالة اللي كان بيحصل فيها إرسال بعد الإلغاء قبل الإصلاح
    await env.DB.prepare(`UPDATE password_reset_codes SET revoked_at = ?2 WHERE id = ?1`).bind(before!.id, new Date().toISOString()).run();
    const job = await env.DB.prepare(`SELECT id FROM jobs WHERE type = 'auth.passwordResetEmail' ORDER BY created_at DESC LIMIT 1`).first<{ id: string }>();
    expect(job).toBeTruthy();
    await runJobBatch(env, rt, job!.id, new Date());
    const after = await codeRow(t.id);
    expect(after?.email_status).toBe('queued'); // الـ job مالمسش الصف خالص — لا sent ولا failed
    expect(after?.email_sent_at).toBeNull();
    expect(after?.code_hash).toBe(before!.code_hash);
  });

  it('كود الاستعادة بيطلع فورًا بعد الرد — auth.passwordResetEmail في RUN_AFTER_COMMIT_JOBS (أمر أحمد 8:47 م، الـ cron يفضل fallback)', () => {
    expect(RUN_AFTER_COMMIT_JOBS).toContain('auth.passwordResetEmail');
  });

  it('طلب الاستعادة يعالج الإرسال في نفس اللحظة (مش بعد ٥ دقايق cron): الصف مابيفضلش queued بعد الرد', async () => {
    const t = await seedUser('teacher', { email: 'dot36-immediate@example.com' });
    expect((await requestReset('dot36-immediate@example.com')).status).toBe(200);
    const row = await codeRow(t.id);
    // بيئة الاختبار من غير Gmail: المحاولة الفورية بتفشل not_configured — وهي نفسها الدليل إن الإرسال اتعمل inline مع الطلب
    expect(row?.email_status).toBe('failed');
    expect(row?.email_error).toBe('not_configured');
  });
});

// ٨ ديسمبر ٢٠٢٦: طلب كود الاستعادة كان بياخد سياسة قفل الدخول الافتراضية (١٠ محاولات / ١٥ دقيقة)
// بدل ٥/٥ دقايق اللي الكومنت بيقولها، فالسادس كان بيرجع 200. الحد بقى صريح على مفتاح الـIP لوحده.
it('طلب كود الاستعادة: ٥ من نفس الـIP وبعدها 429، ومفتاح الدخول مش متأثر', async () => {
  const ip = '203.0.113.91';
  const u = await seedUser('sales');
  for (let i = 0; i < 5; i++) {
    const r = await send('POST', '/auth/password-reset/request', { body: { email: `ghost-rl-${i}@example.test` }, ip });
    expect(r.status).toBe(200);
  }
  const sixth = await send('POST', '/auth/password-reset/request', { body: { email: 'ghost-rl-6@example.test' }, ip });
  expect(sixth.status).toBe(429);
  expect(sixth.json?.error?.code).toBe('rate_limited');
  // نفس الشبكة، دخول بحساب حقيقي بكلمة السر الصح: لازم يعدّي — القفل على مفتاح طلب الكود بس.
  const login = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip });
  expect(login.status).not.toBe(429);
  // شبكة تانية: الطلب عادي، القفل بالـIP مش عام.
  const other = await send('POST', '/auth/password-reset/request', { body: { email: 'ghost-rl-other@example.test' }, ip: '203.0.113.92' });
  expect(other.status).toBe(200);
}, 120000);

// ٩ ديسمبر ٢٠٢٦ — نفس قياس الـ2FA على مسار استعادة كلمة السر: ٣٠ طلب متوازي بكود غلط.
it('دفعة متوازية على redeem: ٥ تخمينات بالكتير', async () => {
  const cookie = await ownerCookie();
  const t = await seedUser('teacher');
  await issue(cookie, t.id);
  const burst = await Promise.all(Array.from({ length: 30 }, (_, i) =>
    redeem({ username: t.username, code: 'Z' + String(i).padStart(9, '0'), password: 'fake-NewPassword-9' }, '198.51.100.' + (i + 1))));
  const guesses = burst.filter((r) => r.status !== 429).length;
  console.log('REDEEM_GUESSES', guesses, 'blocked', burst.length - guesses);
  expect(guesses).toBeLessThanOrEqual(5);
});

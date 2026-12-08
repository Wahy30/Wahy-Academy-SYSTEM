// قرار الإدارة 5 ديسمبر 2026: استثناء تحقق بخطوتين لحساب فحص المحاسب qa_acct1 على الستيدج بس — مربوط بالاسم والبيئة، ومش بيلغي القاعدة لحساب تاني.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { PW, resetAuth, seedUser, send } from './support/auth-harness';

// بيئة التست مش بتحمّل [env.staging.vars] من wrangler.toml (الـminiflare بيقرا [vars] العلوي بس)،
// فالاستثناء لازم يتحدّد في الـenvOverride بنفس قيمة الإعداد المنشور على الستيدج (wrangler.toml:54).
// شرطين مع بعض: APP_ENV='staging' **و** الاسم في القايمة — التستات بتأكد الاتنين.
const STAGING = { APP_ENV: 'staging', MFA_STAGING_EXEMPT: 'qa_acct1,muse_owner,qa_role_admin,qa_role_marketing,qa_role_sales,qa_role_coordinator,qa_role_teacher,qa_role_approver' } as const;
beforeEach(resetAuth);

async function seedAccountant(username: string) {
  const u = await seedUser('coordinator', { username });
  await env.DB.prepare("UPDATE users SET role_key = 'accountant' WHERE id = ?1").bind(u.id).run();
  return u;
}

describe('استثناء التحقق بخطوتين لحساب فحص المحاسب (ستيدج فقط)', () => {
  it('qa_acct1 على الستيدج بيدخل على طول من غير كود', async () => {
    const u = await seedAccountant('qa_acct1');
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, envOverride: STAGING });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ next: 'done' });
    const me = await send('GET', '/auth/me', { cookie: r.cookie, envOverride: STAGING });
    expect(me.status).toBe(200);
    expect(me.json.user).toMatchObject({ username: 'qa_acct1', role: 'accountant' });
  });

  it('نفس الحساب على الإنتاج لازم يظبط تحقق بخطوتين الأول', async () => {
    const u = await seedAccountant('qa_acct1');
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, envOverride: { APP_ENV: 'production' } });
    expect(r.json).toEqual({ next: 'enroll' });
  });

  it('muse_owner (مالك) على الستيدج بيدخل بجلسة كاملة من غير كود', async () => {
    const u = await seedUser('owner', { username: 'muse_owner' });
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, envOverride: STAGING });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ next: 'done' });
    const me = await send('GET', '/auth/me', { cookie: r.cookie, envOverride: STAGING });
    expect(me.status).toBe(200);
    expect(me.json.user).toMatchObject({ username: 'muse_owner', role: 'owner' });
  });

  it('نفس muse_owner على الإنتاج لازم يظبط تحقق بخطوتين الأول', async () => {
    const u = await seedUser('owner', { username: 'muse_owner' });
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, envOverride: { APP_ENV: 'production' } });
    expect(r.json).toEqual({ next: 'enroll' });
  });

  it('محاسب تاني على الستيدج بيتطلب منه التحقق — الاستثناء بالاسم مش بالدور', async () => {
    const u = await seedAccountant('qa_acct2');
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, envOverride: STAGING });
    expect(r.json).toEqual({ next: 'enroll' });
  });

  // الشرطين مع بعض: الاسم في القايمة لوحده مش كفاية. لو الإعداد اتنسخ بالغلط لبيئة الإنتاج، شرط APP_ENV بيمنع الإعفاء.
  it('اسم في القايمة على الإنتاج لازم يظبط تحقق بخطوتين — شرط البيئة مش زينة', async () => {
    const u = await seedAccountant('qa_acct1');
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, envOverride: { APP_ENV: 'production', MFA_STAGING_EXEMPT: STAGING.MFA_STAGING_EXEMPT } });
    expect(r.json).toEqual({ next: 'enroll' });
  });

  // الإعفاء إعداد مش كود: من غير المتغير خالص على الستيدج مفيش إعفاء.
  it('من غير MFA_STAGING_EXEMPT خالص على الستيدج بيتطلب التحقق', async () => {
    const u = await seedAccountant('qa_acct1');
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, envOverride: { APP_ENV: 'staging' } });
    expect(r.json).toEqual({ next: 'enroll' });
  });
});

// أكونتات الأدوار الخمسة للفحص (طلب أحمد 7 ديسمبر 2026): كلها بتدخل على الستيدج من غير authenticator،
// وعلى الإنتاج لازم تحقق بخطوتين عادي — الاستثناء مربوط ببيئة staging بس.
for (const [role, username] of [['admin', 'qa_role_admin'], ['marketing', 'qa_role_marketing'], ['sales', 'qa_role_sales'], ['coordinator', 'qa_role_coordinator'], ['teacher', 'qa_role_teacher'], ['coordinator', 'qa_role_approver']] as const) {
  it(`${username} (${role}) بيدخل على الستيدج من غير كود`, async () => {
    const u = await seedUser(role, { username });
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, envOverride: STAGING });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ next: 'done' });
  });
  // الاستثناء ستيدج بس: admin (من MFA_REQUIRED_ROLES) على الإنتاج لازم يظبط تحقق بخطوتين.
  // باقي الأدوار مش من ضمن MFA_REQUIRED_ROLES، فدخولها على الإنتاج من غير تحقق هو السلوك الصح.
  it(`${username} على الإنتاج${role === 'admin' ? ' لازم تحقق بخطوتين' : ' بيدخل عادي (الدور مش من أدوار 2FA)'}`, async () => {
    const u = await seedUser(role, { username });
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, envOverride: { APP_ENV: 'production' } });
    if (role === 'admin') expect(r.json).not.toEqual({ next: 'done' });
    else expect(r.json).toEqual({ next: 'done' });
  });
}

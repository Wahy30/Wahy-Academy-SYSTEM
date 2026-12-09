// ٨ ديسمبر ٢٠٢٦ — core/auth: ١٦ موضع كانوا بيرموا خطأ من غير سبب. كل واحد بقى له سبب،
// وسبب القفل اتفصل: الحساب المقفول مش الشبكة المقفولة، والجلسة اللي انتهت ليها سببها.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { frt } from './support/families-harness';
import { call } from './support/harness';
import { reasonText } from '../src/shared/error-text';

const login = async (body: unknown) => {
  const res = await call(frt, 'POST', '/api/auth/login', { body });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const reason = (r: { json: any }) => r.json?.error?.reason;
const field = (r: { json: any }) => r.json?.error?.field;

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM login_attempts').run();
});

it('دخول من غير يوزر أو كلمة سر ← field_required على الخانة', async () => {
  const r = await login({ username: '', password: '' });
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('field_required');
  expect(field(r)).toBe('username');
});

it('كلمة سر غلط ← invalid_credentials', async () => {
  const r = await login({ username: 'u_admin', password: 'wrong-password-1' });
  expect(r.status).toBe(401);
  expect(reason(r)).toBe('invalid_credentials');
});

it('قفل الحساب ← account_locked (مش «الشبكة مقفولة»)', async () => {
  for (let i = 0; i < 11; i++) await login({ username: 'u_admin', password: 'wrong-password-' + i });
  const r = await login({ username: 'u_admin', password: 'wrong-password-11' });
  expect(r.status).toBe(429);
  expect(reason(r)).toBe('account_locked');
});

it('حساب مقفول ← account_locked حتى تحت طلبات متوازية (مش ١٠٠ تخمين مجاني)', async () => {
  // ٩ ديسمبر ٢٠٢٦: نفس دفعة متوازية كبيرة. الحجز الذري (`reserveAttempt`) بيمنع أي تخمين زيادة عن الحد،
  // والقفل الموجود أصلًا (`assertNotLocked`) لازم يقول `account_locked` مش «محاولات كتير».
  const burst = await Promise.all(Array.from({ length: 30 }, (_, i) => login({ username: 'u_admin', password: 'wrong-burst-' + i })));
  const guesses = burst.filter((r) => r.status !== 429);
  expect(guesses.length).toBeLessThanOrEqual(5); // الحد ٥ محاولات على الحساب
  const blocked = burst.filter((r) => r.status === 429);
  expect(blocked.length).toBeGreaterThan(0);
  expect(blocked.every((r) => reason(r) === 'account_locked')).toBe(true);
  const after = await login({ username: 'u_admin', password: 'wrong-after' });
  expect(after.status).toBe(429);
  expect(reason(after)).toBe('account_locked');
});

it('خانة مش معروفة ← النص بيسمّي الخانة، مش «حدّث الصفحة»', () => {
  const text = reasonText('field_unknown', 'family_id') ?? '';
  expect(text).toContain('رقم الأسرة');
  expect(text).not.toContain('حدّثها وجرّب');
});

it('الجلسة انتهت ← sign_in_again', async () => {
  const res = await call(frt, 'POST', '/api/auth/logout', { body: {}, headers: { Authorization: 'Bearer x' } });
  expect([401]).toContain(res.status);
  const json = (await res.json().catch(() => null)) as any;
  expect(json?.error?.reason).toBe('sign_in_again');
});

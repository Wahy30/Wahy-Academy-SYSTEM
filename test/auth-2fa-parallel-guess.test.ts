// ٩ ديسمبر ٢٠٢٦ — قياس ثغرة التخمين المتوازي على مسار الـ2FA.
// الـlogin محجوز ذريًا قبل الفحص (`reserveAttempt`)، لكن `/auth/2fa/verify` بيزوّد العداد بعد الفحص.
import { beforeEach, expect, it } from 'vitest';
import { codeFor, PW, resetAuth, seedUser, send, wrongCode } from './support/auth-harness';

beforeEach(resetAuth);

it('دفعة متوازية على /auth/2fa/verify: ٥ تخمينات بالكتير', async () => {
  const u = await seedUser('admin', { totp: true });
  const a = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.240' });
  expect(a.cookie).toBeTruthy();
  const bad = await wrongCode(u.secret!);
  const burst = await Promise.all(Array.from({ length: 30 }, (_, i) =>
    send('POST', '/auth/2fa/verify', { body: { code: bad }, cookie: a.cookie, ip: '198.51.100.' + (i + 1) })));
  const guesses = burst.filter((r) => r.status !== 429).length;
  console.log('GUESSES_ALLOWED', guesses, 'blocked', burst.length - guesses);
  expect(guesses).toBeLessThanOrEqual(5);
});

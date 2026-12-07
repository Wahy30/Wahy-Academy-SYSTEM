// عيب تشغيلي 7 ديسمبر 2026: القفل كان على الـIP بنفس حد الحساب، فـ٥ غلطات على حساب واحد بتقفل مكتب كامل.
// القاعدة الجديدة: الحساب ١٠ محاولات/١٥ دقيقة، والشبكة ٥٠/٥ دقايق، والرسالة بتقول المدة وتفرّق بين الحساب والشبكة.
import { beforeEach, expect, it } from 'vitest';
import { PW, resetAuth, seedUser, send } from './support/auth-harness';

beforeEach(resetAuth);
const wrong = 'wrong-fictional-password';

it('قفل الحساب مايقفلش المكتب: حساب اتقفل 429، وزميله من نفس الشبكة بيدخل عادي', async () => {
  const a = await seedUser('sales'), b = await seedUser('sales'), ip = '198.51.100.7';
  for (let i = 0; i < 10; i++) await send('POST', '/auth/login', { body: { username: a.username, password: wrong }, ip });
  const blocked = await send('POST', '/auth/login', { body: { username: a.username, password: PW }, ip });
  expect(blocked.status).toBe(429);
  expect(blocked.json).toMatchObject({ error: { code: 'rate_limited' } });
  // الرسالة لازم تقول المدة وتقول إن ده قفل — مش «too many failed attempts» مبهمة
  const text = JSON.stringify(blocked.json);
  expect(text).toContain('too_many_attempts');
  expect(text).toContain('دقيقة');
  // نفس الجهاز، حساب تاني: الدخول بيمشي — ده جوهر الإصلاح
  const other = await send('POST', '/auth/login', { body: { username: b.username, password: PW }, ip });
  expect(other.status).toBe(200);
  expect(other.cookie).toBeTruthy();
}, 120000);

it('حد الحساب ١٠ محاولات: ٩ غلطات لسه ٤٠١، والعاشرة بتقفل اللي بعدها', async () => {
  const u = await seedUser('sales');
  for (let i = 0; i < 9; i++) {
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: wrong }, ip: `198.51.100.${20 + i}` });
    expect(r.status).toBe(401);
  }
  const tenth = await send('POST', '/auth/login', { body: { username: u.username, password: wrong }, ip: '198.51.100.40' });
  expect(tenth.status).toBe(401);
  const after = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '198.51.100.41' });
  expect(after.status).toBe(429);
}, 120000);

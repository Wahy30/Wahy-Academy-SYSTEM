// عيب تشغيلي 7 ديسمبر 2026: القفل كان على الـIP بنفس حد الحساب، فـ٥ غلطات على حساب واحد بتقفل مكتب كامل.
// السياسة (قرار أحمد ٢٨ نوفمبر ٢٠٢٦، مسجّل في docs/LOCKOUT_OPTIONS.md:5 وDEPLOY.md:88):
// الحساب ٥ محاولات/٥ دقايق وقفل ٥ دقايق، والشبكة ٥٠/٥ دقايق، والرسالة بتقول المدة وتفرّق بين الحساب والشبكة.
// ٨ ديسمبر ٢٠٢٦: الكود كان ١٠/١٥ (ضعف القرار) — التستات دي بقت بتثبّت ٥/٥/٥.
import { beforeEach, expect, it, vi } from 'vitest';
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
  // ٩ ديسمبر ٢٠٢٦: القفل بقى يقول `account_locked` (كان `too_many_attempts` — نفس سبب قفل الشبكة، فالموظف ميفرقش).
  expect(text).toContain('account_locked');
  expect(text).toContain('٥ دقايق');
  // نفس الجهاز، حساب تاني: الدخول بيمشي — ده جوهر الإصلاح
  const other = await send('POST', '/auth/login', { body: { username: b.username, password: PW }, ip });
  expect(other.status).toBe(200);
  expect(other.cookie).toBeTruthy();
}, 30000);

it('حد الحساب ٥ محاولات: ٤ غلطات لسه ٤٠١، والخامسة بتقفل اللي بعدها', async () => {
  const u = await seedUser('sales');
  for (let i = 0; i < 4; i++) {
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: wrong }, ip: `198.51.100.${20 + i}` });
    expect(r.status).toBe(401);
  }
  const fifth = await send('POST', '/auth/login', { body: { username: u.username, password: wrong }, ip: '198.51.100.40' });
  expect(fifth.status).toBe(401);
  const after = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '198.51.100.41' });
  expect(after.status).toBe(429);
}, 30000);

// ٨ ديسمبر ٢٠٢٦ (WAHY-QA-002): البلاغ كان «٦ محاولات غلط وبعدها الكلمة الصح دخلت» — العتبة كانت ١٠.
it('خمس محاولات غلط تقفل الحساب، والسادسة بالكلمة الصح بترفض ٤٢٩', async () => {
  const u = await seedUser('sales');
  for (let i = 0; i < 5; i++) {
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: wrong }, ip: `198.51.100.${60 + i}` });
    expect(r.status).toBe(401);
  }
  const sixth = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '198.51.100.80' });
  expect(sixth.status).toBe(429);
  expect(sixth.json).toMatchObject({ error: { code: 'rate_limited' } });
}, 30000);

// ٨ ديسمبر ٢٠٢٦: القفل لازم يتفك لوحده — مفيش مسار بيسيب الحساب مقفول للأبد.
it('القفل بيتفك لوحده بعد ٥ دقايق والدخول بالكلمة الصح بيمشي', async () => {
  const u = await seedUser('sales');
  for (let i = 0; i < 5; i++) await send('POST', '/auth/login', { body: { username: u.username, password: wrong }, ip: `198.51.100.${90 + i}` });
  const locked = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '198.51.100.110' });
  expect(locked.status).toBe(429);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date(Date.now() + 6 * 60 * 1000));
    const after = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '198.51.100.111' });
    expect(after.status).toBe(200);
    expect(after.cookie).toBeTruthy();
  } finally { vi.useRealTimers(); }
}, 30000);
// ٨ ديسمبر ٢٠٢٦: موظف حقيقي بيغلط في كلمة السر — متسلسل مش متوازي.
it('٤ غلط ثم الكلمة الصح ← ٢٠٠ (مفيش قفل على موظف غلط ٤ مرات)', async () => {
  const u = await seedUser('sales');
  for (let i = 0; i < 4; i++) {
    const r = await send('POST', '/auth/login', { body: { username: u.username, password: wrong }, ip: `198.51.100.${130 + i}` });
    expect(r.status).toBe(401);
  }
  const ok = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '198.51.100.135' });
  expect(ok.status).toBe(200);
  expect(ok.cookie).toBeTruthy();
}, 30000);

it('٥ غلط ثم الكلمة الصح ← ٤٢٩ ونص القفل فيه المدة', async () => {
  const u = await seedUser('sales');
  for (let i = 0; i < 5; i++) await send('POST', '/auth/login', { body: { username: u.username, password: wrong }, ip: `198.51.100.${140 + i}` });
  const blocked = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '198.51.100.145' });
  expect(blocked.status).toBe(429);
  const text = JSON.stringify(blocked.json);
  expect(text).toContain('مقفول مؤقتًا');
  expect(text).toContain('٥ دقايق');
  expect(text).toContain('account_locked');
  // محاولة تانية جوه نفس النافذة لازم تقول «الحساب»، مش «الشبكة» (كانت بتقول شبكة لأن keys[0] هو الـIP).
  const again = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '198.51.100.146' });
  expect(again.status).toBe(429);
  expect(JSON.stringify(again.json)).toContain('الحساب مقفول مؤقتًا');
}, 30000);

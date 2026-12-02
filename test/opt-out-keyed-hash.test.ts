// P10: الهاش المفتاحي (HMAC بـ pepper) لسجل الكبت — الكتابة بالمفتاح لو متاح، والبحث يغطي المفتاحي والقديم (sha256 سادة).
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createCard, req, resetFamilies } from './support/families-harness';
import { isSuppressed, setSuppressionPepper, suppressionIdentities, suppressionMatchIdentities } from '../src/modules/families/opt-out';
import { sha256Hex } from '../src/shared/crypto';

const PEPPER = btoa('fake-test-pepper-fake-test-pepper-32');
beforeEach(async () => { await env.DB.prepare('DELETE FROM opt_out_suppression').run(); await resetFamilies(); });
afterEach(() => setSuppressionPepper(undefined));

it('مع pepper: الهاش المكتوب مش sha256 سادة، والبحث بيلاقيه، ومفيش pepper = نفس الهاش القديم', async () => {
  const plain = await suppressionIdentities({ email: 'fake.p10a@example.test' });
  expect(plain[0]!.hash).toBe(await sha256Hex('fake.p10a@example.test'));
  setSuppressionPepper(PEPPER);
  const keyed = await suppressionIdentities({ email: 'fake.p10a@example.test' });
  expect(keyed[0]!.hash).not.toBe(plain[0]!.hash);
  expect(keyed[0]!.hash).toMatch(/^[0-9a-f]{64}$/);
  expect((await suppressionIdentities({ email: 'Fake.P10A@example.test ' }))[0]!.hash).toBe(keyed[0]!.hash); // نفس الهوية القانونية
  expect((await suppressionIdentities({ phones: ['+12125550401'] }))[0]!.hash).not.toBe((await suppressionIdentities({ email: '12125550401@example.test' }))[0]!.hash); // فصل النوع
});

it('كبت بصف قديم (sha256) لسه مطابق بعد تشغيل الـ pepper (بحث مزدوج)، والكارت الجديد بيورّث الكبت', async () => {
  const a = await createCard('+12125550402', { email: 'fake.p10b@example.test' });
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: a.family.updated_at })).status).toBe(200); // مكتوب بدون pepper
  setSuppressionPepper(PEPPER);
  expect(await isSuppressed(env.DB, 'ads', await suppressionMatchIdentities({ email: 'fake.p10b@example.test', phones: ['+12125550402'] }))).toBe(true);
  const b = await createCard('+12125550403', { email: 'fake.p10b@example.test' });
  expect((await env.DB.prepare('SELECT ads_opt_out FROM families WHERE id = ?1').bind(b.family.id).first<{ ads_opt_out: number }>())!.ads_opt_out).toBe(1);
});

it('كبت جديد مع pepper بيتكتب مفتاحي (مفيش sha256 سادة للإيميل في الجدول) وبيتطابق، ورفعه بيشتغل', async () => {
  setSuppressionPepper(PEPPER);
  const a = await createCard('+12125550404', { email: 'fake.p10c@example.test' });
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: a.family.updated_at })).status).toBe(200);
  const plainEmail = await sha256Hex('fake.p10c@example.test');
  expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM opt_out_suppression WHERE identity_hash = ?1').bind(plainEmail).first<{ n: number }>())!.n).toBe(0);
  expect(await isSuppressed(env.DB, 'ads', await suppressionMatchIdentities({ email: 'fake.p10c@example.test' }))).toBe(true);
  const fresh = (await env.DB.prepare('SELECT updated_at FROM families WHERE id = ?1').bind(a.family.id).first<{ updated_at: string }>())!.updated_at;
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: false, channel: 'ads', evidence: 'written consent', expected_updated_at: fresh })).status).toBe(200);
  expect(await isSuppressed(env.DB, 'ads', await suppressionMatchIdentities({ email: 'fake.p10c@example.test' }))).toBe(false);
});

it('pepper موجود بس غلط (قصير أو مش base64) بيرمي خطأ بدل الرجوع الصامت للهاش السادة؛ الفاضي/undefined = مش متضبط', () => {
  expect(() => setSuppressionPepper('short')).toThrow(/SUPPRESSION_PEPPER/);
  expect(() => setSuppressionPepper('!'.repeat(44))).toThrow(/SUPPRESSION_PEPPER/);
  expect(() => setSuppressionPepper(btoa('x'.repeat(31)))).toThrow(/SUPPRESSION_PEPPER/);
  expect(() => setSuppressionPepper(undefined)).not.toThrow();
  expect(() => setSuppressionPepper('')).not.toThrow();
  expect(() => setSuppressionPepper(PEPPER)).not.toThrow();
});

it('الإخفاء بيمسح evidence (نص حر) من صفوف الكبت بتاعة الأسرة، والهاش والكبت نفسهم بيفضلوا', async () => {
  const a = await createCard('+12125550405', { email: 'fake.p10d@example.test' });
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: a.family.updated_at })).status).toBe(200);
  await env.DB.prepare("UPDATE opt_out_suppression SET evidence = 'Fake free text with a name' WHERE family_id = ?1").bind(a.family.id).run();
  const fresh = (await env.DB.prepare('SELECT updated_at FROM families WHERE id = ?1').bind(a.family.id).first<{ updated_at: string }>())!.updated_at;
  expect((await req('POST', `/families/${a.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: fresh })).status).toBe(200);
  const rows = (await env.DB.prepare('SELECT evidence, identity_hash FROM opt_out_suppression WHERE family_id = ?1').bind(a.family.id).all<{ evidence: string | null; identity_hash: string }>()).results;
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((r) => r.evidence === null && r.identity_hash.length === 64)).toBe(true);
});

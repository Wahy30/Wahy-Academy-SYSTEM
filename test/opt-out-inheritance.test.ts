// audit-29 متوسط ٥: الكارت اللي بيورّث علم كبت (إنشاء / تعديل إيميل / إضافة رقم / دمج) كل هوياته بتتكتب في سجل الكبت.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { createCard, req, resetFamilies } from './support/families-harness';
import { isSuppressed, suppressionMatchIdentities } from '../src/modules/families/opt-out';

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM opt_out_suppression').run();
  await resetFamilies();
});
const fresh = async (id: string) => (await env.DB.prepare('SELECT updated_at FROM families WHERE id = ?1').bind(id).first<{ updated_at: string }>())!.updated_at;
const sup = (channel: 'ads' | 'messages', o: { email?: string; phone?: string }) =>
  suppressionMatchIdentities({ email: o.email, phones: o.phone ? [o.phone] : [] }).then((ids) => isSuppressed(env.DB, channel, ids));

it('إنشاء كارت بإيميل مكبوت ورقم جديد ← الرقم الجديد كمان مكبوت (إعلانات)', async () => {
  const a = await createCard('+12125550301', { email: 'fake.inh1@example.test' });
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: a.family.updated_at })).status).toBe(200);
  const b = await createCard('+12125550302', { email: 'fake.inh1@example.test' });
  expect((await env.DB.prepare('SELECT ads_opt_out FROM families WHERE id = ?1').bind(b.family.id).first<{ ads_opt_out: number }>())!.ads_opt_out).toBe(1);
  expect(await sup('ads', { phone: '+12125550302' })).toBe(true);
});

it('دمج كارت مكبوت في كارت بإيميل ورقم مختلفين ← هويات الناتج كلها مكبوتة', async () => {
  const a = await createCard('+12125550303', { email: 'fake.inh2a@example.test' });
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: a.family.updated_at })).status).toBe(200);
  const b = await createCard('+12125550304', { email: 'fake.inh2b@example.test' });
  const r = await req('POST', `/families/${b.family.id}/merge`, 'admin', { source_family_id: a.family.id, expected_updated_at: await fresh(b.family.id), source_expected_updated_at: await fresh(a.family.id) });
  expect(r.status).toBe(200);
  expect(await sup('ads', { email: 'fake.inh2b@example.test' })).toBe(true);
  expect(await sup('ads', { phone: '+12125550304' })).toBe(true);
  expect(await sup('messages', { phone: '+12125550304' })).toBe(false);
});

it('إضافة رقم مكبوت لكارت مفتوح ← إيميل الكارت ورقمه الأصلي يتكتبوا', async () => {
  const a = await createCard('+12125550305');
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: true, expected_updated_at: a.family.updated_at })).status).toBe(200);
  expect((await req('POST', `/families/${a.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: await fresh(a.family.id) })).status).toBe(200);
  const b = await createCard('+12125550306', { email: 'fake.inh3b@example.test' });
  expect((await req('POST', `/families/${b.family.id}/contacts`, 'admin', { phone: '+12125550305', relation: 'father' })).status).toBe(201);
  expect(await sup('messages', { email: 'fake.inh3b@example.test' })).toBe(true);
  expect(await sup('messages', { phone: '+12125550306' })).toBe(true);
});

it('N2: رفع الكبت عن الكارت الناتج من الدمج بيرفع هويات الكارت المندمج كمان (مفيش صفوف يتيمة)', async () => {
  const a = await createCard('+12125550307', { email: 'fake.inh4a@example.test' });
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: a.family.updated_at })).status).toBe(200);
  const b = await createCard('+12125550308', { email: 'fake.inh4b@example.test' });
  expect((await req('POST', `/families/${b.family.id}/merge`, 'admin', { source_family_id: a.family.id, expected_updated_at: await fresh(b.family.id), source_expected_updated_at: await fresh(a.family.id) })).status).toBe(200);
  expect(await sup('ads', { email: 'fake.inh4a@example.test' })).toBe(true);
  expect((await req('POST', `/families/${b.family.id}/opt-out`, 'admin', { opt_out: false, channel: 'ads', evidence: 'written consent', expected_updated_at: await fresh(b.family.id) })).status).toBe(200);
  for (const o of [{ email: 'fake.inh4a@example.test' }, { email: 'fake.inh4b@example.test' }, { phone: '+12125550307' }, { phone: '+12125550308' }]) expect(await sup('ads', o)).toBe(false);
});

it('N1 (Gemini ٣٩): كارتين ممنوعين بنفس الإيميل — رفع الأول مبيرفعش حماية التاني', async () => {
  const a = await createCard('+12125550309', { email: 'fake.inh5@example.test' });
  const b = await createCard('+12125550310', { email: 'fake.inh5@example.test' });
  for (const c of [a, b]) expect((await req('POST', `/families/${c.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: await fresh(c.family.id) })).status).toBe(200);
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: false, channel: 'ads', evidence: 'written consent', expected_updated_at: await fresh(a.family.id) })).status).toBe(200);
  expect(await sup('ads', { email: 'fake.inh5@example.test' })).toBe(true); // التاني لسه ممنوع
  expect(await sup('ads', { phone: '+12125550309' })).toBe(false); // رقم الأول اترفع
  expect(await sup('ads', { phone: '+12125550310' })).toBe(true);
});

it('N3 (Gemini ٤٠): كارت ممنوع اندمج فيه كارت بإيميل C — رفع كارت تالت بنفس إيميل C مبيرفعش حماية الناتج', async () => {
  const a = await createCard('+12125550311', { email: 'fake.inh6shared@example.test' }); // المصدر
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: a.family.updated_at })).status).toBe(200);
  const b = await createCard('+12125550312', { email: 'fake.inh6b@example.test' }); // الهدف (إيميل مختلف)
  expect((await req('POST', `/families/${b.family.id}/merge`, 'admin', { source_family_id: a.family.id, expected_updated_at: await fresh(b.family.id), source_expected_updated_at: await fresh(a.family.id) })).status).toBe(200);
  const c = await createCard('+12125550313', { email: 'fake.inh6shared@example.test' }); // بيورّث الكبت من الإيميل
  expect((await req('POST', `/families/${c.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: await fresh(c.family.id) })).status).toBe(200);
  expect((await req('POST', `/families/${c.family.id}/opt-out`, 'admin', { opt_out: false, channel: 'ads', evidence: 'written consent', expected_updated_at: await fresh(c.family.id) })).status).toBe(200);
  expect(await sup('ads', { email: 'fake.inh6shared@example.test' })).toBe(true); // الناتج (b) لسه ممنوع ويحتاج الـ hash ده
  expect(await sup('ads', { phone: '+12125550313' })).toBe(false);
});

it('N3 سلسلة ٣ مستويات (Gemini ٤١): A→B→C — رفع كارت تالت بإيميل A مبيرفعش حماية C', async () => {
  const a = await createCard('+12125550314', { email: 'fake.inh7a@example.test' });
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: a.family.updated_at })).status).toBe(200);
  const b = await createCard('+12125550315', { email: 'fake.inh7b@example.test' });
  expect((await req('POST', `/families/${b.family.id}/merge`, 'admin', { source_family_id: a.family.id, expected_updated_at: await fresh(b.family.id), source_expected_updated_at: await fresh(a.family.id) })).status).toBe(200);
  const c = await createCard('+12125550316', { email: 'fake.inh7c@example.test' });
  expect((await req('POST', `/families/${c.family.id}/merge`, 'admin', { source_family_id: b.family.id, expected_updated_at: await fresh(c.family.id), source_expected_updated_at: await fresh(b.family.id) })).status).toBe(200);
  const d = await createCard('+12125550317', { email: 'fake.inh7a@example.test' });
  expect((await req('POST', `/families/${d.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: await fresh(d.family.id) })).status).toBe(200);
  expect((await req('POST', `/families/${d.family.id}/opt-out`, 'admin', { opt_out: false, channel: 'ads', evidence: 'written consent', expected_updated_at: await fresh(d.family.id) })).status).toBe(200);
  expect(await sup('ads', { email: 'fake.inh7a@example.test' })).toBe(true);
  expect(await sup('ads', { email: 'fake.inh7b@example.test' })).toBe(true);
  expect(await sup('ads', { phone: '+12125550317' })).toBe(false);
});

it('audit-26-45 (3): حماية الكارت التاني بتتحدد بالهاش القانوني مش lower(trim(email)) — إيميل بحرف غير مرئي', async () => {
  const a = await createCard('+12125550311', { email: 'fake.inh6@example.test' });
  const b = await createCard('+12125550312', { email: 'fake.inh6x@example.test' });
  await env.DB.prepare('UPDATE families SET email = ?2, portal_auth_version = portal_auth_version + 1 WHERE id = ?1').bind(b.family.id, 'fake.inh6\u200b@example.test').run(); // نفس الإيميل القانوني بشكل كتابة مختلف
  for (const c of [a, b]) expect((await req('POST', `/families/${c.family.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: await fresh(c.family.id) })).status).toBe(200);
  expect((await req('POST', `/families/${a.family.id}/opt-out`, 'admin', { opt_out: false, channel: 'ads', evidence: 'written consent', expected_updated_at: await fresh(a.family.id) })).status).toBe(200);
  expect(await sup('ads', { email: 'fake.inh6@example.test' })).toBe(true); // التاني لسه ممنوع بنفس الهوية القانونية
});

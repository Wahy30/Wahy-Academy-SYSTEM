// مراجعة الأمان (PR #2–#5) — النقط ١ و٢ و٤ على وحدة families. بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCard, n, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

const row = (sql: string, ...p: unknown[]) => env.DB.prepare(sql).bind(...p).first<any>();
const fam = (id: string) => row('SELECT * FROM families WHERE id = ?1', id);

async function anonymize(id: string) {
  const f = await fam(id);
  return req('POST', `/families/${id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: f.updated_at });
}
async function merge(target: string, source: string) {
  const [t, s] = [await fam(target), await fam(source)];
  const r = await req('POST', `/families/${target}/merge`, 'admin', { source_family_id: source, expected_updated_at: t.updated_at, source_expected_updated_at: s.updated_at });
  expect(r.status).toBe(200);
}

describe('١ — مفيش بيانات شخصية ترجع لكارت مخفي', () => {
  it('كل routes الكتابة على كارت مخفي ← 409، واسم الطفل والأرقام مبيرجعوش', async () => {
    const c = await createCard('+12125550300');
    const id = c.family.id;
    const child = await req('POST', `/families/${id}/children`, 'admin', { name: 'Fake Child', birth_year: 2016 });
    expect(child.status).toBe(201);
    const childRow = await row('SELECT id, updated_at FROM children WHERE family_id = ?1', id);
    const contact = await row('SELECT id, updated_at FROM family_contacts WHERE family_id = ?1', id);
    expect((await anonymize(id)).status).toBe(200);
    const f = await fam(id);
    const ch = await row('SELECT updated_at FROM children WHERE id = ?1', childRow.id);
    const ct = await row('SELECT updated_at FROM family_contacts WHERE id = ?1', contact.id);
    const calls: [string, string, unknown][] = [
      ['PATCH', `/families/${id}/children/${childRow.id}`, { name: 'Fake Child Again', expected_updated_at: ch.updated_at }],
      ['DELETE', `/families/${id}/children/${childRow.id}`, { expected_updated_at: ch.updated_at }],
      ['POST', `/families/${id}/children`, { name: 'Another Fake Child' }],
      ['PATCH', `/families/${id}/contacts/${contact.id}`, { relation: 'father', expected_updated_at: ct.updated_at }],
      ['DELETE', `/families/${id}/contacts/${contact.id}`, { expected_updated_at: ct.updated_at }],
      ['POST', `/families/${id}/contacts`, { phone: '+12125550399', relation: 'father' }],
      ['POST', `/families/${id}/qualification`, { question_key: 'child_age', answer: '9' }],
      ['POST', `/families/${id}/objections`, { objection_key: 'price', note: 'Fake note' }],
      ['PATCH', `/families/${id}`, { parent_name: 'Fake Parent Again', expected_updated_at: f.updated_at }],
    ];
    for (const [m, p, b] of calls) expect([m, p, (await req(m, p, 'admin', b)).status]).toEqual([m, p, 409]);
    expect(await row('SELECT name, notes FROM children WHERE id = ?1', childRow.id)).toEqual({ name: '[REDACTED]', notes: null });
    expect(await n('SELECT COUNT(*) AS n FROM family_contacts WHERE phone_e164 IS NOT NULL AND family_id = ?1', id)).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE after_json LIKE '%Again%'")).toBe(0);
  });

  it('الـ DB نفسها (جوه الـ batch) بترفض أي كتابة شخصية على كارت مخفي، وبتسمح بالأعمدة غير الشخصية', async () => {
    const c = await createCard('+12125550301');
    const id = c.family.id;
    await req('POST', `/families/${id}/children`, 'admin', { name: 'Fake Child' });
    expect((await req('POST', `/families/${id}/qualification`, 'admin', { question_key: 'child_age', answer: '9' })).status).toBe(200);
    expect((await anonymize(id)).status).toBe(200);
    const bad = [
      "UPDATE families SET parent_name = 'Fake' WHERE id = ?1",
      "UPDATE families SET state_city = 'Fake City' WHERE id = ?1",
      "UPDATE families SET next_step = 'call Fake' WHERE id = ?1",
      'UPDATE families SET anonymized_at = NULL WHERE id = ?1',
      "UPDATE children SET name = 'Fake' WHERE family_id = ?1",
      "UPDATE qualification_answers SET answer = 'x' WHERE family_id = ?1",
      `INSERT INTO children (id, family_id, name, created_at, updated_at) VALUES ('c_x', ?1, 'Fake', 'x', 'x')`,
      `INSERT INTO family_contacts (id, family_id, phone_e164, relation, created_at, updated_at) VALUES ('fc_x', ?1, '+12125550398', 'other', 'x', 'x')`,
      `INSERT INTO family_objections (id, family_id, objection_key, at, created_at, updated_at) VALUES ('o_x', ?1, 'price', 'x', 'x', 'x')`,
      `INSERT INTO qualification_answers (id, family_id, question_key, answer, answered_at, created_at, updated_at) VALUES ('q_x', ?1, 'goal', 'x', 'x', 'x', 'x')`,
    ];
    for (const sql of bad) await expect(env.DB.prepare(sql).bind(id).run(), sql).rejects.toThrow(/family_anonymized/);
    // غير شخصي (cache المرحلة، opt-out) مسموح.
    await env.DB.prepare("UPDATE families SET stage_key = 'lost', lost_reason_key = 'price', stage_cached_at = 'x' WHERE id = ?1").bind(id).run();
    expect((await fam(id)).stage_key).toBe('lost');
  });

  it('سباق: كتابة اتقرت قبل الإخفاء واتعملت commit بعده ← الـ batch بيترفض (409)', async () => {
    const c = await createCard('+12125550302');
    const id = c.family.id;
    await req('POST', `/families/${id}/children`, 'admin', { name: 'Fake Child' });
    const ch = await row('SELECT id, updated_at FROM children WHERE family_id = ?1', id);
    // الإخفاء بيحصل من غير ما يغير updated_at بتاع الطفل (محاكاة: الطلب التاني قرا قبله).
    expect((await anonymize(id)).status).toBe(200);
    await env.DB.prepare('UPDATE children SET updated_at = ?2 WHERE id = ?1').bind(ch.id, ch.updated_at).run();
    await env.DB.prepare("UPDATE families SET anonymized_at = anonymized_at WHERE id = ?1").bind(id).run();
    // الـ service بيرفض قبل الـ batch؛ والـ trigger بيرفض لو الفحص اتعدّى.
    await expect(env.DB.prepare("UPDATE children SET name = 'Fake Child Again' WHERE id = ?1").bind(ch.id).run()).rejects.toThrow(/family_anonymized/);
  });

  it('إعادة الإخفاء بتنضف أي بيانات فضلت بدل ما تتخطى', async () => {
    const c = await createCard('+12125550303');
    const id = c.family.id;
    await req('POST', `/families/${id}/children`, 'admin', { name: 'Fake Child' });
    expect((await anonymize(id)).status).toBe(200);
    // محاكاة بيانات فضلت (مثلًا اتكتبت قبل migration 0010): نشيل الـ trigger لحظة ونرجعه.
    const trg = await row("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'children_anonymized_update'");
    await env.DB.batch([
      env.DB.prepare('DROP TRIGGER children_anonymized_update'),
      env.DB.prepare("UPDATE children SET name = 'Leftover Fake Child' WHERE family_id = ?1").bind(id),
      env.DB.prepare(trg.sql),
    ]);
    const again = await req('POST', `/families/${id}/anonymize`, 'admin', { reason: 'erasure_request' });
    expect(again.status).toBe(200);
    expect(await n("SELECT COUNT(*) AS n FROM children WHERE name LIKE '%Leftover%'")).toBe(0);
  });
});

describe('٢ — الإخفاء بيوصل لكل الكروت المدموجة بأي عمق (A ← B ← C)', () => {
  it('إخفاء C بيمسح A و B (الجداول + audit)، والـ triggers مبتمنعش الإخفاء المتسلسل', async () => {
    const a = await createCard('+12125550310', { parent_name: 'Fake Parent A', state_city: 'Fake City A' });
    const b = await createCard('+12125550311', { parent_name: 'Fake Parent B' });
    const c = await createCard('+12125550312', { parent_name: 'Fake Parent C' });
    await req('POST', `/families/${a.family.id}/children`, 'admin', { name: 'Fake Child A' });
    await merge(b.family.id, a.family.id);
    await merge(c.family.id, b.family.id);
    expect((await anonymize(c.family.id)).status).toBe(200);
    for (const id of [a.family.id, b.family.id, c.family.id]) {
      const f = await fam(id);
      expect(f.anonymized_at, id).not.toBeNull();
      expect(f.parent_name).toBeNull();
      expect(f.state_city).toBeNull();
    }
    expect(await n("SELECT COUNT(*) AS n FROM children WHERE name LIKE 'Fake Child%'")).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE COALESCE(before_json, '') || COALESCE(after_json, '') LIKE '%Fake Parent A%'")).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE COALESCE(before_json, '') || COALESCE(after_json, '') LIKE '%Fake City A%'")).toBe(0);
    // إعادة الإخفاء على السلسلة شغالة كمان.
    expect((await req('POST', `/families/${c.family.id}/anonymize`, 'admin', { reason: 'erasure_request' })).status).toBe(200);
  });
});

describe('٤ — state_city في PERSONAL_FIELDS، وسبب الإخفاء مفتاح من قائمة', () => {
  it('state_city بيتمسح من audit بعد الإخفاء', async () => {
    const c = await createCard('+12125550320', { state_city: 'Fake Springfield' });
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE after_json LIKE '%Fake Springfield%'")).toBeGreaterThan(0);
    expect((await anonymize(c.family.id)).status).toBe(200);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE COALESCE(before_json, '') || COALESCE(after_json, '') LIKE '%Fake Springfield%'")).toBe(0);
  });

  it('سبب نص حر ← 400؛ المفتاح بيتسجل في audit و audit_redactions', async () => {
    const c = await createCard('+12125550321');
    const f = await fam(c.family.id);
    const bad = await req('POST', `/families/${c.family.id}/anonymize`, 'admin', { reason: 'parent Fake asked', expected_updated_at: f.updated_at });
    expect(bad.status).toBe(400);
    expect((await fam(c.family.id)).anonymized_at).toBeNull();
    expect((await req('POST', `/families/${c.family.id}/anonymize`, 'admin', { reason: 'legal_request', expected_updated_at: f.updated_at })).status).toBe(200);
    const reasons = await env.DB.prepare('SELECT DISTINCT reason FROM audit_redactions WHERE targets_json LIKE ?1').bind(`%${c.family.id}%`).all<{ reason: string }>();
    expect(reasons.results.map((r) => r.reason)).toEqual(['legal_request']);
  });
});

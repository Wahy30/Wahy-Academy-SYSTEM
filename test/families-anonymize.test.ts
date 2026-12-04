// مهمة ٣ — ملاحظات تغطية «إخفاء الهوية». بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { PERSONAL_FIELDS, redactAudit, REDACTED } from '../src/worker/audit-redaction';
import { TxImpl, auditStatement } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
import { createCard, n, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

const PII = /Fake Parent|Fake Kid|example\.test|\+1212555|2125550|evenings after 6/;

describe('الستر في القائمة (Gemini 134)', () => {
  it('صف الأسرة المخفية في قائمة الأسر: مفيش «[REDACTED]» خام — next_step بيتعرض «مخفي بطلب صاحبه»', async () => {
    const card = await createCard('+12125550220', { notes: 'Fake Parent prefers evenings after 6' });
    const id = card.family.id;
    await req('POST', `/families/${id}/children`, 'admin', { name: 'Fake Kid' });
    await req('POST', `/families/${id}/qualification`, 'admin', { question_key: 'email', answer: 'fake.parent@example.test' });
    await req('POST', `/families/${id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: card.family.updated_at });
    const list = await req('GET', '/families', 'admin');
    expect(list.status).toBe(200);
    const row = (list.json.families as Record<string, unknown>[]).find((f) => f.id === id);
    expect(row).toBeDefined();
    expect(JSON.stringify(row)).not.toContain(REDACTED);
    expect(row!.next_step).toBe('مخفي بطلب صاحبه');
  });

  it('تفاصيل الأسرة المخفية: next_step بيتعرض «مخفي بطلب صاحبه» مش «[REDACTED]» خام', async () => {
    const card = await createCard('+12125550221', { notes: 'x' });
    const id = card.family.id;
    await req('POST', `/families/${id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: card.family.updated_at });
    const detail = await req('GET', `/families/${id}`, 'admin');
    expect(detail.status).toBe(200);
    expect(detail.json.family.next_step).toBe('مخفي بطلب صاحبه');
    expect(JSON.stringify(detail.json.family)).not.toContain(REDACTED);
  });
});

describe('route الإخفاء: الإدارة بس', () => {
  it('المبيعات والتسويق والتنسيق والمدرس ← 403؛ الإدارة والمالك ← مسموح', async () => {
    const c = await createCard('+12125550200');
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) {
      expect((await req('POST', `/families/${c.family.id}/anonymize`, role, { reason: 'erasure_request', expected_updated_at: c.family.updated_at })).status).toBe(403);
    }
    expect((await req('POST', `/families/${c.family.id}/anonymize`, 'admin', { expected_updated_at: c.family.updated_at })).status).toBe(400); // سبب إجباري
    expect((await req('POST', `/families/${c.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: c.family.updated_at })).status).toBe(200);
  });
});

describe('إخفاء هوية أسرة كاملة', () => {
  async function seeded() {
    const c = await createCard('+12125550210', { notes: 'Fake Parent prefers evenings after 6' });
    const id = c.family.id;
    await req('POST', `/families/${id}/contacts`, 'admin', { phone: '+12125550211', relation: 'father' });
    await req('POST', `/families/${id}/children`, 'admin', { name: 'Fake Kid', notes: 'Fake Kid is shy' });
    await req('POST', `/families/${id}/qualification`, 'admin', { question_key: 'email', answer: 'fake.parent@example.test' });
    await req('POST', `/families/${id}/objections`, 'admin', { objection_key: 'price', note: 'call +12125550210 later' });
    // سجلات بنية تحتية فيها بيانات (زي ما ممكن تحصل من handler فشل أو job قديم)
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO events (id, name, payload_json, emitted_by, at, status, attempts, last_error, updated_at)
         VALUES (?1, 'family.updated', ?2, 'user:u_admin', '2026-11-20T00:00:00Z', 'failed', 1, 'handler x: bad phone +12125550210', '2026-11-20T00:00:00Z')`,
      ).bind(ulid(), JSON.stringify({ familyId: id, fields: ['notes'], extra: { parent_name: 'Fake Parent' } })),
      env.DB.prepare(
        `INSERT INTO jobs (id, type, payload_json, status, error, created_at, updated_at) VALUES (?1, 'import', ?2, 'failed', 'row 3: Fake Parent', 'x', 'x')`,
      ).bind(ulid(), JSON.stringify({ rows: [{ phone: '+12125550211', child_name: 'Fake Kid' }] })),
      env.DB.prepare(
        `INSERT INTO tasks (id, scope, family_id, type_key, title, due_at, assignee_id, created_at, updated_at)
         VALUES (?1, 'family', ?2, 'followup', 'Call Fake Parent', 'x', 'u_sales', 'x', 'x')`,
      ).bind(ulid(), id),
      // سطر audit فيه بيانات متداخلة وجوه مصفوفة
      auditStatement(env.DB, {
        actor: 'user:u_admin', userId: 'u_admin', requestId: null, at: '2026-11-20T00:00:00.000Z',
        entity: 'families', entityId: id, action: 'import',
        after: { source: { full_name: 'Fake Parent', parent_phone: '+12125550210', whatsapp: '+12125550211' }, kids: [{ child_name: 'Fake Kid', level_key: 'beginner' }], messages: [{ message_text: 'evenings after 6', at: 'x' }] },
      }),
    ]);
    return (await req('GET', `/families/${id}`, 'admin')).json;
  }

  it('البيانات الشخصية بتتمسح من الجداول وaudit (متداخل) وevents وjobs وtasks؛ الأرقام المجمعة بتفضل', async () => {
    const card = await seeded();
    const id = card.family.id;
    const auditCount = await n('SELECT COUNT(*) AS n FROM audit_log');
    const r = await req('POST', `/families/${id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: card.family.updated_at });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ok: true, events: expect.any(Number), jobs: 1, tasks: 1 });

    // الجداول
    const f = await env.DB.prepare('SELECT * FROM families WHERE id = ?1').bind(id).first<any>();
    expect(f).toMatchObject({ parent_name: null, email: null, notes: null, contact_opt_out: 1, source_key: 'whatsapp_ad', timezone: 'America/New_York' });
    expect(f.anonymized_at).not.toBeNull();
    expect(await n('SELECT COUNT(*) AS n FROM family_contacts WHERE family_id = ?1 AND phone_e164 IS NOT NULL', id)).toBe(0);
    const dump = async (sql: string) => JSON.stringify((await env.DB.prepare(sql).bind(id).all()).results);
    for (const t of ['children', 'qualification_answers', 'family_objections', 'family_contacts']) {
      expect(await dump(`SELECT * FROM ${t} WHERE family_id = ?1`)).not.toMatch(PII);
    }
    // audit_log: ولا سطر اتمسح، وكل القيم الشخصية راحت (حتى المتداخلة)
    expect(await n('SELECT COUNT(*) AS n FROM audit_log')).toBeGreaterThan(auditCount);
    const all = await env.DB.prepare(
      `SELECT COALESCE(before_json, '') || COALESCE(after_json, '') AS j FROM audit_log
       WHERE entity_id = ?1 OR entity_id IN (SELECT id FROM family_contacts WHERE family_id = ?1)
          OR entity_id IN (SELECT id FROM children WHERE family_id = ?1)
          OR entity_id IN (SELECT id FROM qualification_answers WHERE family_id = ?1)
          OR entity_id IN (SELECT id FROM family_objections WHERE family_id = ?1)`,
    ).bind(id).all<{ j: string }>();
    expect(all.results.length).toBeGreaterThan(5);
    for (const row of all.results) expect(row.j).not.toMatch(PII);
    const nested = await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity_id = ?1 AND action = 'import'").bind(id).first<{ after_json: string }>();
    expect(JSON.parse(nested!.after_json)).toEqual({
      source: { full_name: REDACTED, parent_phone: REDACTED, whatsapp: REDACTED },
      kids: [{ child_name: REDACTED, level_key: 'beginner' }],
      messages: [{ message_text: REDACTED, at: 'x' }],
    });
    // events / jobs / tasks
    expect(await dump(`SELECT payload_json, last_error FROM events WHERE instr(payload_json, ?1) > 0`)).not.toMatch(PII);
    expect(JSON.stringify((await env.DB.prepare('SELECT payload_json, error FROM jobs').all()).results)).not.toMatch(PII);
    expect(await dump('SELECT title FROM tasks WHERE family_id = ?1')).not.toMatch(PII);
    // حدث للوحدات التانية
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'family.anonymized'")).toBe(1);
    // الرقم بقى متاح لكارت جديد
    expect((await req('POST', '/families', 'admin', { ...(await import('./support/families-harness')).cardInput('+12125550210') })).status).toBe(201);
  });

  it('إعادة الطلب بتكمّل الإخفاء من غير ما تكسر حاجة (idempotent)', async () => {
    const card = await seeded();
    const id = card.family.id;
    await req('POST', `/families/${id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: card.family.updated_at });
    const again = await req('POST', `/families/${id}/anonymize`, 'admin', { reason: 'erasure_request' });
    expect(again.status).toBe(200);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'family.anonymized'")).toBe(2); // مراجعة الأمان نقطة ١: الإعادة بتنضف تاني وبتبلّغ الوحدات التانية تنضف هي كمان
  });

  it('كارت اتدمج قبل كده ← بيانات الكارت المدموج كمان بتتمسح', async () => {
    const t = await createCard('+12125550220', { parent_name: 'Fake Parent' });
    const s = await createCard('+12125550221', { parent_name: 'Fake Parent Dup' });
    const m = await req('POST', `/families/${t.family.id}/merge`, 'admin', {
      source_family_id: s.family.id, expected_updated_at: t.family.updated_at, source_expected_updated_at: s.family.updated_at,
    });
    await req('POST', `/families/${t.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: m.json.family.updated_at });
    const src = await env.DB.prepare('SELECT parent_name FROM families WHERE id = ?1').bind(s.family.id).first<any>();
    expect(src.parent_name).toBeNull();
    const rows = await env.DB.prepare('SELECT COALESCE(before_json, \'\') || COALESCE(after_json, \'\') AS j FROM audit_log WHERE entity_id IN (?1, ?2)').bind(t.family.id, s.family.id).all<{ j: string }>();
    for (const r of rows.results) expect(r.j).not.toMatch(PII);
  });
});

describe('redactAudit: المتداخل والمصفوفات + الـ trigger', () => {
  it('بيمسح على أي مستوى، والـ trigger لسه بيرفض أي تزوير متداخل', async () => {
    const e = ulid();
    await auditStatement(env.DB, {
      actor: 'user:u_sales', userId: 'u_sales', requestId: null, at: '2026-11-20T00:00:00.000Z', entity: 'families', entityId: e, action: 'update',
      before: { list: [{ phone_e164: '+12125550230' }, { phone_e164: '+12125550231' }], notes: ['a', 'b'], count: 2 },
      after: { deep: { deeper: { email: 'fake@example.test', ok: 1 } }, phone: 2125550230 },
    }).run();
    await redactAudit(env.DB, { targets: [{ entity: 'families', entityId: e }], reason: 't', actor: 'user:u_admin', userId: 'u_admin' });
    const row = await env.DB.prepare('SELECT id, before_json, after_json FROM audit_log WHERE entity_id = ?1').bind(e).first<any>();
    expect(JSON.parse(row.before_json)).toEqual({ list: [{ phone_e164: REDACTED }, { phone_e164: REDACTED }], notes: [REDACTED, REDACTED], count: 2 });
    expect(JSON.parse(row.after_json)).toEqual({ deep: { deeper: { email: REDACTED, ok: 1 } }, phone: REDACTED });

    // تصريح مفتوح يدويًا: تغيير قيمة متداخلة غير شخصية ← مرفوض
    const gate = ulid();
    await env.DB.prepare(
      "INSERT INTO audit_redactions (id, targets_json, fields_json, reason, requested_by, status, created_at, updated_at) VALUES (?1, ?2, '[\"email\"]', 't', 'cron:test', 'open', 'x', 'x')",
    ).bind(gate, JSON.stringify([`families:${e}`])).run();
    const forged = JSON.stringify({ deep: { deeper: { email: REDACTED, ok: 999 } }, phone: REDACTED });
    await expect(env.DB.prepare('UPDATE audit_log SET after_json = ?2, redaction_id = ?3 WHERE id = ?1').bind(row.id, forged, gate).run()).rejects.toThrow(/append-only/);
    const reshaped = JSON.stringify({ deep: { deeper: { email: REDACTED } }, phone: REDACTED });
    await expect(env.DB.prepare('UPDATE audit_log SET after_json = ?2, redaction_id = ?3 WHERE id = ?1').bind(row.id, reshaped, gate).run()).rejects.toThrow(/append-only/);
    await env.DB.prepare("UPDATE audit_redactions SET status = 'closed' WHERE id = ?1").bind(gate).run();
  });
});

describe('ممنوع بيانات شخصية في حمولة الأحداث والـ jobs', () => {
  it('tx.emit و tx.enqueueJob بيرفضوا أي حقل شخصي (حتى متداخل)', () => {
    const tx = new TxImpl({ db: env.DB, module: { name: 'families', tables: ['families'], emits: ['family.updated'] }, actor: 'user:u_admin' });
    expect(() => tx.emit('family.updated', { familyId: 'f', fields: ['x'], extra: { phone: '+1' } } as any)).toThrow(/personal field/);
    expect(() => tx.enqueueJob('import', { rows: [{ child_name: 'x' }] })).toThrow(/personal field/);
    expect(() => tx.enqueueJob('import', { importId: 'imp_1' })).not.toThrow();
  });
});

describe('مراجعة PR #4 نقطة ٢ و٥', () => {
  it('ctwa_clid بيتمسح، وcampaign_id/ad_id بيفضلوا', async () => {
    const c = await createCard('+12125550240');
    await env.DB.prepare(
      `INSERT INTO ads_attribution (id, family_id, ctwa_clid, campaign_id, ad_id, clicked_at, touch, created_at, updated_at)
       VALUES (?1, ?2, 'fake_clid_123', 'c_fake', 'ad_fake', 'x', 'first', 'x', 'x')`,
    ).bind(ulid(), c.family.id).run();
    await req('POST', `/families/${c.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: c.family.updated_at });
    const a = await env.DB.prepare('SELECT ctwa_clid, campaign_id, ad_id FROM ads_attribution WHERE family_id = ?1').bind(c.family.id).first();
    expect(a).toEqual({ ctwa_clid: null, campaign_id: 'c_fake', ad_id: 'ad_fake' });
  });

  it('الحقول اللي بتتمسح ثابتة من PERSONAL_FIELDS — الطلب ميقدرش يغيرها', async () => {
    const c = await createCard('+12125550241');
    const r = await req('POST', `/families/${c.family.id}/anonymize`, 'admin', {
      reason: 'erasure_request', expected_updated_at: c.family.updated_at, fields: ['stage_key', 'source_key'],
    });
    expect(r.status).toBe(200);
    const { results } = await env.DB.prepare('SELECT fields_json FROM audit_redactions WHERE targets_json LIKE ?1').bind(`%${c.family.id}%`).all<{ fields_json: string }>();
    expect(results.length).toBeGreaterThan(0);
    for (const g of results) expect(JSON.parse(g.fields_json)).toEqual([...PERSONAL_FIELDS]);
    const f = await env.DB.prepare('SELECT stage_key, source_key FROM families WHERE id = ?1').bind(c.family.id).first();
    expect(f).toEqual({ stage_key: 'new_conversation', source_key: 'whatsapp_ad' });
    const after = await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity = 'families' AND entity_id = ?1 AND action = 'create'").bind(c.family.id).first<{ after_json: string }>();
    expect(JSON.parse(after!.after_json)).toMatchObject({ source_key: 'whatsapp_ad' });
  });
});

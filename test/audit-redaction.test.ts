import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { redactAudit, REDACTED } from '../src/worker/audit-redaction';
import { auditStatement } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';
import { count } from './support/harness';

// بيانات وهمية بالكامل.
async function seedAudit(entity: string, entityId: string, before: unknown, after: unknown) {
  const s = auditStatement(env.DB, {
    actor: 'user:u_sales',
    userId: 'u_sales',
    requestId: 'req_1',
    at: '2026-11-20T10:00:00.000Z',
    entity,
    entityId,
    action: 'update',
    before,
    after,
  });
  await s.run();
}

const row = (entity: string, entityId: string) =>
  env.DB.prepare('SELECT * FROM audit_log WHERE entity = ?1 AND entity_id = ?2 ORDER BY at').bind(entity, entityId).all<Record<string, string | null>>();

describe('مهمة ١ — إخفاء الهوية: redaction جوه audit_log', () => {
  let fam: string;
  let other: string;
  beforeEach(async () => {
    fam = ulid();
    other = ulid();
    await seedAudit('families', fam, { parent_name: 'Test Parent', email: 'parent@example.test', stage_key: 'qualified' }, { parent_name: 'Test Parent 2', email: 'p2@example.test', stage_key: 'paid' });
    await seedAudit('family_contacts', `${fam}-c1`, null, { phone_e164: '+12125550100', relation: 'mother', family_id: fam });
    await seedAudit('families', other, null, { parent_name: 'Other Parent', email: 'o@example.test' });
  });

  it('السطور بتفضل، والحقول الشخصية بتتمسح، والباقي (مين/إمتى/إيه/غير الشخصي) سليم', async () => {
    const before = await count('SELECT COUNT(*) AS n FROM audit_log');
    const { rows, redactionId } = await redactAudit(env.DB, {
      targets: [{ entity: 'families', entityId: fam }, { entity: 'family_contacts', entityId: `${fam}-c1` }],
      reason: 'طلب مسح بيانات (اختبار)',
      actor: 'user:u_admin',
      userId: 'u_admin',
    });
    expect(rows).toBe(2);
    // مفيش سطر اتمسح — زاد سطر واحد بس (تسجيل عملية الـ redaction نفسها)
    expect(await count('SELECT COUNT(*) AS n FROM audit_log')).toBe(before + 1);

    const f = (await row('families', fam)).results[0]!;
    expect(JSON.parse(f.before_json!)).toEqual({ parent_name: REDACTED, email: REDACTED, stage_key: 'qualified' });
    expect(JSON.parse(f.after_json!)).toEqual({ parent_name: REDACTED, email: REDACTED, stage_key: 'paid' });
    expect(f).toMatchObject({ actor: 'user:u_sales', user_id: 'u_sales', action: 'update', at: '2026-11-20T10:00:00.000Z', request_id: 'req_1', redaction_id: redactionId });

    const c = (await row('family_contacts', `${fam}-c1`)).results[0]!;
    expect(JSON.parse(c.after_json!)).toEqual({ phone_e164: REDACTED, relation: 'mother', family_id: fam });
    expect(c.before_json).toBeNull();

    // أسرة تانية متلمستش
    const o = (await row('families', other)).results[0]!;
    expect(JSON.parse(o.after_json!)).toEqual({ parent_name: 'Other Parent', email: 'o@example.test' });
    expect(o.redaction_id).toBeNull();

    // مفيش أي قيمة شخصية فاضلة في أي سطر للأسرة
    const all = await env.DB.prepare("SELECT before_json || after_json AS j FROM audit_log WHERE entity_id IN (?1, ?2)").bind(fam, `${fam}-c1`).all<{ j: string | null }>();
    for (const r of all.results) expect(r.j ?? '').not.toMatch(/Test Parent|example\.test|\+1212/);
  });

  it('عملية الـ redaction نفسها متسجلة في audit من غير قيم شخصية، والتصريح اتقفل', async () => {
    const { redactionId } = await redactAudit(env.DB, { targets: [{ entity: 'families', entityId: fam }], reason: 'اختبار', actor: 'user:u_admin', userId: 'u_admin' });
    const a = await env.DB.prepare("SELECT user_id, action, after_json FROM audit_log WHERE entity = 'audit_log' AND entity_id = ?1").bind(redactionId).first<{ user_id: string; action: string; after_json: string }>();
    expect(a).toMatchObject({ user_id: 'u_admin', action: 'redact' });
    expect(a!.after_json).not.toMatch(/Test Parent|example\.test/);
    const g = await env.DB.prepare('SELECT status, rows_redacted FROM audit_redactions WHERE id = ?1').bind(redactionId).first();
    expect(g).toEqual({ status: 'closed', rows_redacted: 1 });
  });

  it('UPDATE و DELETE العاديين لسه بيترفضوا — قبل وبعد الـ redaction', async () => {
    const id = (await row('families', fam)).results[0]!.id!;
    await expect(env.DB.prepare("UPDATE audit_log SET after_json = '{}' WHERE id = ?1").bind(id).run()).rejects.toThrow(/append-only/);
    await redactAudit(env.DB, { targets: [{ entity: 'families', entityId: fam }], reason: 'اختبار', actor: 'user:u_admin', userId: 'u_admin' });
    await expect(env.DB.prepare("UPDATE audit_log SET after_json = '{}' WHERE id = ?1").bind(id).run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare('DELETE FROM audit_log WHERE id = ?1').bind(id).run()).rejects.toThrow(/append-only/);
  });

  it('تصريح مقفول ميفتحش تعديل، وتصريح مفتوح ميسمحش بتغيير أعمدة الهوية ولا سطور برّا الأهداف', async () => {
    const { redactionId } = await redactAudit(env.DB, { targets: [{ entity: 'families', entityId: fam }], reason: 'اختبار', actor: 'user:u_admin', userId: 'u_admin' });
    const id = (await row('families', other)).results[0]!.id!;
    // إعادة استخدام تصريح مقفول
    await expect(env.DB.prepare('UPDATE audit_log SET redaction_id = ?2 WHERE id = ?1').bind(id, ulid()).run()).rejects.toThrow();
    await expect(env.DB.prepare("UPDATE audit_redactions SET status = 'open' WHERE id = ?1").bind(redactionId).run()).rejects.toThrow(/only be closed/);
    await expect(env.DB.prepare('DELETE FROM audit_redactions').run()).rejects.toThrow(/append-only/);

    // تصريح مفتوح يدويًا (مش من الطريق الرسمي) لسطر fam بس
    const gate = ulid();
    await env.DB.prepare(
      "INSERT INTO audit_redactions (id, targets_json, fields_json, reason, requested_by, status, created_at, updated_at) VALUES (?1, ?2, '[]', 't', 'cron:test', 'open', 'x', 'x')",
    ).bind(gate, JSON.stringify([`families:${fam}`])).run();
    const famId = (await row('families', fam)).results[0]!.id!;
    // تغيير عمود هوية ← مرفوض
    await expect(env.DB.prepare("UPDATE audit_log SET redaction_id = ?2, actor = 'user:someone_else' WHERE id = ?1").bind(famId, gate).run()).rejects.toThrow(/append-only/);
    // سطر برّا الأهداف ← مرفوض
    await expect(env.DB.prepare('UPDATE audit_log SET redaction_id = ?2 WHERE id = ?1').bind(id, gate).run()).rejects.toThrow(/append-only/);
    await env.DB.prepare("UPDATE audit_redactions SET status = 'closed' WHERE id = ?1").bind(gate).run();
  });

  it('مدخلات غلط بتترفض قبل أي كتابة', async () => {
    const base = { reason: 'x', actor: 'user:u_admin' as const, userId: 'u_admin' };
    await expect(redactAudit(env.DB, { ...base, targets: [] })).rejects.toThrow(/target/);
    await expect(redactAudit(env.DB, { ...base, targets: [{ entity: 'families', entityId: fam }], reason: ' ' })).rejects.toThrow(/reason/);
    await expect(redactAudit(env.DB, { ...base, targets: [{ entity: 'families', entityId: fam }], fields: ["x', 'y"] })).rejects.toThrow(/invalid/);
  });
});

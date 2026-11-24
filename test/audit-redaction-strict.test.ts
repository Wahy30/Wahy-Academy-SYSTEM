// نقطة المراجعة ٣: حتى مع تصريح مفتوح، الـ UPDATE لازم يكون «مسح قيم» بس:
// نفس المفاتيح، وكل قيمة يا زي ما هي يا '[REDACTED]' لحقل من حقول التصريح.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { auditStatement } from '../src/worker/tx';
import { redactAudit, REDACTED } from '../src/worker/audit-redaction';
import { ulid } from '../src/shared/ulid';

let fam: string;
let rowId: string;
let gate: string;

async function openGate(fields: string[]) {
  gate = ulid();
  await env.DB.prepare(
    "INSERT INTO audit_redactions (id, targets_json, fields_json, reason, requested_by, status, created_at, updated_at) VALUES (?1, ?2, ?3, 't', 'cron:test', 'open', 'x', 'x')",
  ).bind(gate, JSON.stringify([`families:${fam}`]), JSON.stringify(fields)).run();
}
const closeGate = () => env.DB.prepare("UPDATE audit_redactions SET status = 'closed' WHERE id = ?1").bind(gate).run();
const tryUpdate = (before: string | null, after: string | null) =>
  env.DB.prepare('UPDATE audit_log SET before_json = ?2, after_json = ?3, redaction_id = ?4 WHERE id = ?1').bind(rowId, before, after, gate).run();

describe('مراجعة ٣ — trigger الـ redaction بيقبل مسح القيم بس', () => {
  beforeEach(async () => {
    fam = ulid();
    const s = auditStatement(env.DB, {
      actor: 'user:u_sales', userId: 'u_sales', requestId: null, at: '2026-11-20T10:00:00.000Z',
      entity: 'families', entityId: fam, action: 'update',
      before: { parent_name: 'Test Parent', email: 'p@example.test', stage_key: 'qualified', meta: { a: 1 } },
      after: { parent_name: 'Test Parent 2', email: 'p2@example.test', stage_key: 'paid', meta: { a: 2 } },
    });
    await s.run();
    rowId = (await env.DB.prepare("SELECT id FROM audit_log WHERE entity = 'families' AND entity_id = ?1").bind(fam).first<{ id: string }>())!.id;
    await openGate(['parent_name', 'email']);
  });

  it('تزوير محتوى (تغيير قيمة غير شخصية) ← مرفوض', async () => {
    await expect(tryUpdate(
      JSON.stringify({ parent_name: REDACTED, email: REDACTED, stage_key: 'lost', meta: { a: 1 } }),
      JSON.stringify({ parent_name: REDACTED, email: REDACTED, stage_key: 'paid', meta: { a: 2 } }),
    )).rejects.toThrow(/append-only/);
    await closeGate();
  });

  it('مسح حقل مش في التصريح ← مرفوض', async () => {
    await expect(tryUpdate(
      JSON.stringify({ parent_name: REDACTED, email: REDACTED, stage_key: REDACTED, meta: { a: 1 } }),
      JSON.stringify({ parent_name: 'Test Parent 2', email: 'p2@example.test', stage_key: 'paid', meta: { a: 2 } }),
    )).rejects.toThrow(/append-only/);
    await closeGate();
  });

  it('شيل مفتاح أو إضافة مفتاح أو تغيير nested ← مرفوض', async () => {
    const after = JSON.stringify({ parent_name: 'Test Parent 2', email: 'p2@example.test', stage_key: 'paid', meta: { a: 2 } });
    await expect(tryUpdate(JSON.stringify({ email: REDACTED, stage_key: 'qualified', meta: { a: 1 } }), after)).rejects.toThrow(/append-only/);
    await expect(tryUpdate(JSON.stringify({ parent_name: REDACTED, email: REDACTED, stage_key: 'qualified', meta: { a: 1 }, x: 1 }), after)).rejects.toThrow(/append-only/);
    await expect(tryUpdate(JSON.stringify({ parent_name: REDACTED, email: REDACTED, stage_key: 'qualified', meta: { a: 9 } }), after)).rejects.toThrow(/append-only/);
    await expect(tryUpdate(null, after)).rejects.toThrow(/append-only/);
    await closeGate();
  });

  it('مسح صحيح لحقول التصريح بس ← مقبول، والطريق الرسمي لسه شغال', async () => {
    await tryUpdate(
      JSON.stringify({ parent_name: REDACTED, email: REDACTED, stage_key: 'qualified', meta: { a: 1 } }),
      JSON.stringify({ parent_name: REDACTED, email: 'p2@example.test', stage_key: 'paid', meta: { a: 2 } }),
    );
    await closeGate();
    const fam2 = fam;
    const r = await redactAudit(env.DB, { targets: [{ entity: 'families', entityId: fam2 }], reason: 'x', actor: 'user:u_admin', userId: 'u_admin' });
    expect(r.rows).toBe(1);
    const row = await env.DB.prepare('SELECT after_json FROM audit_log WHERE id = ?1').bind(rowId).first<{ after_json: string }>();
    expect(JSON.parse(row!.after_json)).toEqual({ parent_name: REDACTED, email: REDACTED, stage_key: 'paid', meta: { a: 2 } });
  });
});

// مراجعة PR #4 نقطة ١: الإخفاء لو وقع في النص وإعادة الطلب. بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { anonymizeSteps } from '../src/modules/families/service';
import { createCard, n, req, resetFamilies } from './support/families-harness';

const fault = { failAudit: false };
const realAudit = anonymizeSteps.redactAudit;
vi.spyOn(anonymizeSteps, 'redactAudit').mockImplementation(async (...a) => {
  if (fault.failAudit) throw new Error('simulated failure in audit redaction');
  return realAudit(...a);
});

beforeEach(async () => {
  fault.failAudit = false;
  await resetFamilies();
});

const PHONE = /2125550300|2125550301/;

describe('إعادة الإخفاء بعد فشل جزئي', () => {
  it('الخطوة الأخيرة وقعت ← events/jobs/tasks اتمسحت قبل الأرقام، وإعادة الطلب بتكمّل audit', async () => {
    const c = await createCard('+12125550300');
    const id = c.family.id;
    await req('POST', `/families/${id}/contacts`, 'admin', { phone: '+12125550301', relation: 'father' });
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO events (id, name, payload_json, emitted_by, at, status, attempts, last_error, updated_at)
         VALUES (?1, 'family.updated', ?2, 'user:u_admin', 'x', 'failed', 1, 'handler: bad +12125550300', 'x')`,
      ).bind(ulid(), JSON.stringify({ familyId: id, fields: [] })),
      // job مش فيه id الأسرة — بيتلاقي بالرقم بس
      env.DB.prepare(`INSERT INTO jobs (id, type, payload_json, status, error, created_at, updated_at) VALUES (?1, 'import', ?2, 'failed', 'row 2: +12125550301', 'x', 'x')`)
        .bind(ulid(), JSON.stringify({ line: 'Fake Parent,+12125550301' })),
      env.DB.prepare(
        `INSERT INTO tasks (id, scope, family_id, type_key, title, due_at, assignee_id, created_at, updated_at) VALUES (?1, 'family', ?2, 'followup', 'Call +12125550300', 'x', 'u_sales', 'x', 'x')`,
      ).bind(ulid(), id),
    ]);

    fault.failAudit = true;
    const first = await req('POST', `/families/${id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: c.family.updated_at });
    expect(first.status).toBe(500);
    // الأرقام اتمسحت من الجداول، والـ audit لسه فيه بيانات
    expect(await n('SELECT COUNT(*) AS n FROM family_contacts WHERE family_id = ?1 AND phone_e164 IS NOT NULL', id)).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'family_contacts' AND after_json LIKE '%2125550300%'")).toBe(1);
    // بس events/jobs/tasks اتمسحت قبل الأرقام
    const infra = JSON.stringify([
      (await env.DB.prepare('SELECT last_error FROM events WHERE last_error IS NOT NULL').all()).results,
      (await env.DB.prepare('SELECT payload_json, error FROM jobs').all()).results,
      (await env.DB.prepare('SELECT title FROM tasks').all()).results,
    ]);
    expect(infra).not.toMatch(PHONE);

    fault.failAudit = false;
    const retry = await req('POST', `/families/${id}/anonymize`, 'admin', { reason: 'erasure_request' });
    expect(retry.status).toBe(200);
    const audit = await env.DB.prepare("SELECT COALESCE(before_json, '') || COALESCE(after_json, '') AS j FROM audit_log WHERE entity <> 'audit_log'").all<{ j: string }>();
    for (const r of audit.results) expect(r.j).not.toMatch(PHONE);
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'family.anonymized'")).toBe(2); // مراجعة الأمان نقطة ١: الإعادة بتنضف تاني وبتبلّغ الوحدات التانية تنضف هي كمان
  });
});

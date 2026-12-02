// بند التشديد ٢: سجل كبت الـ opt-out (hash فقط، بيعيش بعد الإخفاء) + قناة الإعلانات المنفصلة + رجوع الموافقة بدليل.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM opt_out_suppression').run();
  await resetFamilies();
});

const fresh = async (id: string) => (await env.DB.prepare('SELECT updated_at FROM families WHERE id = ?1').bind(id).first<{ updated_at: string }>())!.updated_at;
const optOut = (id: string, at: string, over: Record<string, unknown> = {}) =>
  req('POST', `/families/${id}/opt-out`, 'admin', { opt_out: true, expected_updated_at: at, ...over });
const flags = (id: string) => env.DB.prepare('SELECT contact_opt_out, ads_opt_out FROM families WHERE id = ?1').bind(id).first<{ contact_opt_out: number; ads_opt_out: number }>();
const supRows = () => env.DB.prepare('SELECT channel, identity_kind, identity_hash, evidence, lifted_at FROM opt_out_suppression').all<Record<string, unknown>>();

describe('سجل كبت الـ opt-out (بند التشديد ٢)', () => {
  it('المنع بيكتب كبت بالـ hash بس — مفيش رقم أو إيميل مقروء في السجل', async () => {
    const c = await createCard('+12125550101', { email: 'fake.optout@example.test' });
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    const rows = (await supRows()).results;
    expect(rows.length).toBeGreaterThanOrEqual(2); // phone + email
    for (const row of rows) {
      expect(row.identity_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(row)).not.toContain('12125550101');
      expect(JSON.stringify(row)).not.toContain('fake.optout');
    }
  });

  it('كارت جديد بنفس رقم كارت اتمنع واتخفى يبدأ ممنوع (القناتين) — الكبت عاش بعد الإخفاء', async () => {
    const c = await createCard('+12125550102');
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    expect((await req('POST', `/families/${c.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: await fresh(c.family.id) })).status).toBe(200);
    const c2 = await createCard('+12125550102');
    expect(await flags(c2.family.id)).toMatchObject({ contact_opt_out: 1, ads_opt_out: 1 });
  });

  it('منع الرسايل بس ← الكارت الجديد ممنوع رسايل مش إعلانات، والعكس بقناة ads', async () => {
    const c = await createCard('+12125550103', { email: 'fake.c3same@example.test' });
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    const c2 = await createCard('+12125550104', { email: 'fake.c3same@example.test' }); // نفس الإيميل
    expect(await flags(c2.family.id)).toMatchObject({ contact_opt_out: 1, ads_opt_out: 0 });
    // قناة الإعلانات منفصلة
    const a = await createCard('+12125550105', { email: 'fake.c3ads@example.test' });
    expect((await optOut(a.family.id, a.family.updated_at, { channel: 'ads' })).status).toBe(200);
    expect(await flags(a.family.id)).toMatchObject({ contact_opt_out: 0, ads_opt_out: 1 });
    const rows = (await supRows()).results.filter((r) => r.channel === 'ads');
    expect(rows.length).toBeGreaterThanOrEqual(1);
  });

  it('رجوع الموافقة: من غير دليل 400، وبدليل 200 والكبت بيترفع وبيتسجل الدليل', async () => {
    const c = await createCard('+12125550106', { email: 'fake.back@example.test' });
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    const noEvidence = await req('POST', `/families/${c.family.id}/opt-out`, 'admin', { opt_out: false, expected_updated_at: await fresh(c.family.id) });
    expect(noEvidence.status).toBe(400);
    expect((await flags(c.family.id))?.contact_opt_out).toBe(1);
    const ok = await req('POST', `/families/${c.family.id}/opt-out`, 'admin', { opt_out: false, expected_updated_at: await fresh(c.family.id), evidence: 'رسالة واتساب من ولي الأمر بطلب استئناف التواصل (لقطة محفوظة)' });
    expect(ok.status).toBe(200);
    expect((await flags(c.family.id))?.contact_opt_out).toBe(0);
    const rows = (await supRows()).results;
    expect(rows.length).toBeGreaterThanOrEqual(1);
    for (const row of rows) expect(row.lifted_at).toBeTruthy();
    // كارت تالت بنفس الإيميل بعد رفع الكبت ← مش ممنوع
    const c3 = await createCard('+12125550107', { email: 'fake.back@example.test' });
    expect(await flags(c3.family.id)).toMatchObject({ contact_opt_out: 0, ads_opt_out: 0 });
  });

  it('إضافة رقم مكبوت لكارت موجود بتفرض opt-out على الكارت', async () => {
    const a = await createCard('+12125550108', { email: 'fake.c5a@example.test' });
    expect((await optOut(a.family.id, a.family.updated_at)).status).toBe(200);
    expect((await req('POST', `/families/${a.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: await fresh(a.family.id) })).status).toBe(200);
    const b = await createCard('+12125550109', { email: 'fake.c5b@example.test' });
    expect((await flags(b.family.id))?.contact_opt_out).toBe(0);
    const r = await req('POST', `/families/${b.family.id}/contacts`, 'admin', { phone: '+1 (212) 555-0108', relation: 'father' });
    expect(r.status).toBeLessThan(300);
    expect((await flags(b.family.id))?.contact_opt_out).toBe(1);
  });
});

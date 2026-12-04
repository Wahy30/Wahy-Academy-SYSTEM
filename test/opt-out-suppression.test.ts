// بند التشديد ٢: سجل كبت الـ opt-out (hash فقط، بيعيش بعد الإخفاء) + قناة الإعلانات المنفصلة + رجوع الموافقة بدليل.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCard, frt, req, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { suppressionIdentities } from '../src/modules/families/opt-out';
import { normalizeEmail } from '../src/integrations/meta-capi';
import { sha256Hex } from '../src/shared/crypto';

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM opt_out_suppression').run();
  await resetFamilies();
});

const fresh = async (id: string) => (await env.DB.prepare('SELECT updated_at FROM families WHERE id = ?1').bind(id).first<{ updated_at: string }>())!.updated_at;
const optOut = (id: string, at: string, over: Record<string, unknown> = {}) =>
  req('POST', `/families/${id}/opt-out`, 'admin', { opt_out: true, expected_updated_at: at, ...over });
const flags = (id: string) => env.DB.prepare('SELECT contact_opt_out, ads_opt_out FROM families WHERE id = ?1').bind(id).first<{ contact_opt_out: number; ads_opt_out: number }>();
const supRows = () => env.DB.prepare('SELECT channel, identity_kind, identity_hash, evidence, reason, lifted_at, lifted_by FROM opt_out_suppression').all<Record<string, unknown>>();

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

describe('تشديدات مراجعة م112 (P3/P5)', () => {
  it('قناة غير معروفة («Ads»/«meta») ← 400، مفيش fallback صامت للرسايل', async () => {
    const c = await createCard('+12125550190');
    const r = await optOut(c.family.id, c.family.updated_at, { channel: 'Ads' });
    expect(r.status).toBe(400);
    expect(await flags(c.family.id)).toMatchObject({ contact_opt_out: 0, ads_opt_out: 0 });
    const r2 = await optOut(c.family.id, c.family.updated_at, { channel: 'meta' });
    expect(r2.status).toBe(400);
  });

  it('إضافة رقم مكبوت للإعلانات بس لكارت موجود بتفرض ads_opt_out عليه', async () => {
    const a = await createCard('+12125550191');
    expect((await optOut(a.family.id, a.family.updated_at, { channel: 'ads' })).status).toBe(200);
    // تحرير الرقم (محذوف من كارت A) عشان يتضاف لكارت تاني — الكبت المكتوب وقت المنع هو اللي بيحكم.
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1').bind(a.family.id).run();
    const b = await createCard('+12125550192');
    const r = await req('POST', `/families/${b.family.id}/contacts`, 'admin', { phone: '+12125550191', relation: 'father' });
    expect(r.status).toBe(201);
    expect(await flags(b.family.id)).toMatchObject({ contact_opt_out: 0, ads_opt_out: 1 }); // إعلانات بس — الرسايل مفتوحة
  });
});

describe('تشديدات مراجعة م112 (P4/P6)', () => {
  it('الدمج: كارت عليه ads_opt_out بيتدمج في كارت مفتوح ← الناتج ممنوع إعلانات', async () => {
    const a = await createCard('+12125550193', { email: 'fake.mergea@example.test' });
    expect((await optOut(a.family.id, a.family.updated_at, { channel: 'ads' })).status).toBe(200);
    const b = await createCard('+12125550194', { email: 'fake.mergeb@example.test' });
    expect(await flags(b.family.id)).toMatchObject({ contact_opt_out: 0, ads_opt_out: 0 }); // B نضيف قبل الدمج
    const r = await req('POST', `/families/${b.family.id}/merge`, 'admin', {
      source_family_id: a.family.id,
      expected_updated_at: await fresh(b.family.id),
      source_expected_updated_at: await fresh(a.family.id),
    });
    expect(r.status).toBe(200);
    expect(await flags(b.family.id)).toMatchObject({ ads_opt_out: 1 });
    const atB = (await env.DB.prepare('SELECT ads_opt_out_at FROM families WHERE id = ?1').bind(b.family.id).first<{ ads_opt_out_at: string | null }>())!.ads_opt_out_at;
    const atA = (await env.DB.prepare('SELECT ads_opt_out_at FROM families WHERE id = ?1').bind(a.family.id).first<{ ads_opt_out_at: string | null }>())!.ads_opt_out_at;
    expect(atB).toBe(atA); // توقيت المنع بينتقل بالدمج
  });

  it('كارت ممنوع واتضافله رقم جديد ← الرقم الجديد بينكتب في سجل الكبت', async () => {
    const c = await createCard('+12125550195', { email: 'fake.flagged@example.test' });
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    const before = (await supRows()).results.length; // رقم + إيميل وقت المنع
    expect((await req('POST', `/families/${c.family.id}/contacts`, 'admin', { phone: '+12125550196', relation: 'father' })).status).toBe(201);
    const rows = (await supRows()).results;
    expect(rows.length).toBe(before + 1); // الرقم الجديد اتكتب في سجل الكبت
    // وتأكيد إنه هاش الرقم الجديد فعلًا: لو حذفناه من الكارت واتعمل كارت جديد بنفس الرقم يبدأ ممنوع.
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1 AND phone_e164 = ?2').bind(c.family.id, '+12125550196').run();
    const c2 = await createCard('+12125550196', { email: 'fake.other@example.test' });
    expect(await flags(c2.family.id)).toMatchObject({ contact_opt_out: 1 });
  });
});

describe('تشديدات مراجعة م112 (P2: قواعد الرفع)', () => {
  it('كبت ناتج عن إخفاء هوية ميترفعش من كارت تاني بنفس الرقم (S2)', async () => {
    const x = await createCard('+12125550197', { email: 'fake.erased@example.test' });
    expect((await req('POST', `/families/${x.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: x.family.updated_at })).status).toBe(200);
    for (const row of (await supRows()).results) expect(row.reason).toBe('erasure'); // تأكيد خام على العمود الجديد (F6)
    const y = await createCard('+12125550197', { email: 'fake.erased@example.test' });
    expect(await flags(y.family.id)).toMatchObject({ contact_opt_out: 1, ads_opt_out: 1 }); // الكبت اشتغل
    const lift = await req('POST', `/families/${y.family.id}/opt-out`, 'admin', { opt_out: false, expected_updated_at: await fresh(y.family.id), evidence: 'رسالة واتساب من ولي الأمر بطلب الاشتراك من جديد (مرجع محفوظ)' });
    expect(lift.status).toBe(200); // الكارت نفسه يتفتح
    expect((await flags(y.family.id))?.contact_opt_out).toBe(0);
    // لكن صف إخفاء الهوية يفضل مكبوت: كارت تالت بنفس الرقم يبدأ ممنوع.
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1').bind(y.family.id).run();
    await env.DB.prepare('DELETE FROM families WHERE id = ?1').bind(y.family.id).run();
    const z = await createCard('+12125550197', { email: 'fake.erased@example.test' });
    expect(await flags(z.family.id)).toMatchObject({ contact_opt_out: 1, ads_opt_out: 1 }); // الإخفاء بيكتب القناتين (F6)
  });

  it('إعادة الكبت بعد رفع مبتنزّلش سبب الإخفاء لـ opt_out (F1)', async () => {
    const x = await createCard('+12125550199', { email: 'fake.f1@example.test' });
    expect((await req('POST', `/families/${x.family.id}/anonymize`, 'admin', { reason: 'erasure_request', expected_updated_at: x.family.updated_at })).status).toBe(200);
    const y = await createCard('+12125550199', { email: 'fake.f1@example.test' });
    // رفع أول (الكارت يتفتح) ← بعده opt-out صريح بيضرب ON CONFLICT على صفوف الـ erasure —
    // لو الـ CASE نازّل السبب لـ opt_out، الرفع التاني هيرفع الصفوف فعليًا والكارت التالت هيفتح.
    const lift1 = await req('POST', `/families/${y.family.id}/opt-out`, 'admin', { opt_out: false, expected_updated_at: await fresh(y.family.id), evidence: 'رسالة واتساب من ولي الأمر بطلب استئناف التواصل (لقطة محفوظة)' });
    expect(lift1.status).toBe(200);
    expect((await flags(y.family.id))?.contact_opt_out).toBe(0);
    expect((await optOut(y.family.id, await fresh(y.family.id))).status).toBe(200);
    const lift2 = await req('POST', `/families/${y.family.id}/opt-out`, 'admin', { opt_out: false, expected_updated_at: await fresh(y.family.id), evidence: 'رسالة واتساب تانية من ولي الأمر بطلب استئناف التواصل (لقطة محفوظة)' });
    expect(lift2.status).toBe(200);
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1').bind(y.family.id).run();
    await env.DB.prepare('DELETE FROM families WHERE id = ?1').bind(y.family.id).run();
    const z = await createCard('+12125550199', { email: 'fake.f1@example.test' });
    expect(await flags(z.family.id)).toMatchObject({ contact_opt_out: 1 }); // لسه مكبوت رغم دورة منع/رفع
  });

  it('الرفع لمالك/إدارة بس: دور المبيعات 403 (S3)', async () => {
    const c = await createCard('+12125550198');
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    const r = await req('POST', `/families/${c.family.id}/opt-out`, 'sales', { opt_out: false, expected_updated_at: await fresh(c.family.id), evidence: 'رسالة واتساب من ولي الأمر بطلب استئناف التواصل (لقطة محفوظة)' });
    expect(r.status).toBe(403);
    expect((await flags(c.family.id))?.contact_opt_out).toBe(1);
  });

  it('الرفع لمالك/إدارة بس: المدرس 403 ومفتاح API 403 (F6)', async () => {
    const c = await createCard('+12125550230');
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    const evidence = 'رسالة واتساب من ولي الأمر بطلب استئناف التواصل (لقطة محفوظة)';
    const rt = await req('POST', `/families/${c.family.id}/opt-out`, 'teacher', { opt_out: false, expected_updated_at: await fresh(c.family.id), evidence });
    expect(rt.status).toBe(403);
    const rs = await call(frt, 'POST', `/api/families/${c.family.id}/opt-out`, { token: 'families.write', body: { opt_out: false, expected_updated_at: await fresh(c.family.id), evidence } });
    expect(rs.status).toBe(403);
    expect((await flags(c.family.id))?.contact_opt_out).toBe(1);
  });

  it('دليل أقل من 10 أحرف ← 400 والكارت يفضل ممنوع (F6)', async () => {
    const c = await createCard('+12125550231');
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    const r = await req('POST', `/families/${c.family.id}/opt-out`, 'admin', { opt_out: false, expected_updated_at: await fresh(c.family.id), evidence: 'قصير' });
    expect(r.status).toBe(400);
    expect((await flags(c.family.id))?.contact_opt_out).toBe(1);
  });

  it('المالك بدليل طويل يرفع بنجاح ومين رفع بيتسجل خامًا (F6)', async () => {
    const c = await createCard('+12125550232');
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    const r = await req('POST', `/families/${c.family.id}/opt-out`, 'owner', { opt_out: false, expected_updated_at: await fresh(c.family.id), evidence: 'رسالة واتساب من ولي الأمر بطلب استئناف التواصل (لقطة محفوظة)' });
    expect(r.status).toBe(200);
    expect((await flags(c.family.id))?.contact_opt_out).toBe(0);
    const rows = (await supRows()).results;
    expect(rows.length).toBeGreaterThanOrEqual(1);
    for (const row of rows) {
      expect(row.lifted_at).toBeTruthy();
      expect(row.lifted_by).toBe('user:u_owner');
    }
  });
});

describe('تشديدات مراجعة م112 (S7: تعديل الإيميل)', () => {
  it('كارت ممنوع واتعدل إيميله ← الإيميل الجديد بينكتب في الكبت وبيمنع كارت جديد (S7)', async () => {
    const c = await createCard('+12125550200', { email: 'fake.old@example.test' });
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    const r = await req('PATCH', `/families/${c.family.id}`, 'admin', { email: 'fake.new@example.test', expected_updated_at: await fresh(c.family.id) });
    expect(r.status).toBe(200);
    const c2 = await createCard('+12125550201', { email: 'fake.new@example.test' });
    expect(await flags(c2.family.id)).toMatchObject({ contact_opt_out: 1 });
  });

  it('تعديل إيميل كارت مفتوح لإيميل مكبوت ← الكارت يتمنع (الاتجاه العكسي)', async () => {
    const a = await createCard('+12125550202', { email: 'fake.sup@example.test' });
    expect((await optOut(a.family.id, a.family.updated_at)).status).toBe(200);
    const b = await createCard('+12125550203', { email: 'fake.free@example.test' });
    const r = await req('PATCH', `/families/${b.family.id}`, 'admin', { email: 'fake.sup@example.test', expected_updated_at: await fresh(b.family.id) });
    expect(r.status).toBe(200);
    expect(await flags(b.family.id)).toMatchObject({ contact_opt_out: 1 });
  });
});

describe('تشديدات مراجعة م112 (P1: الملء الرجعي)', () => {
  it('كارت قديم متعلّم عليه المنع قبل وجود السجل ← بعد الملء الرجعي كارت جديد بنفس الرقم يبدأ ممنوع (S1)', async () => {
    const c = await createCard('+12125550210', { email: 'fake.legacy@example.test' });
    // محاكاة كارت قديم: العلم مرفوع يدويًا من غير صفوف كبت.
    await env.DB.prepare('UPDATE families SET contact_opt_out = 1, contact_opt_out_at = ?2 WHERE id = ?1').bind(c.family.id, new Date().toISOString()).run();
    expect((await supRows()).results.length).toBe(0);
    const r = await req('POST', '/families/backfill-opt-out-suppression', 'admin', {});
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ families: 1, unrecoverable_anonymized: 0 });
    expect((r.json as { rows: number }).rows).toBe(2); // رقم + إيميل
    // إعادة التشغيل idempotent: مفيش صفوف جديدة، والاتنين بيتعدّوا skipped.
    const r2 = await req('POST', '/families/backfill-opt-out-suppression', 'admin', {});
    expect((r2.json as { rows: number }).rows).toBe(0);
    expect((r2.json as { skipped: number }).skipped).toBe(2);
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1').bind(c.family.id).run();
    const c2 = await createCard('+12125550210', { email: 'fake.legacy@example.test' });
    expect(await flags(c2.family.id)).toMatchObject({ contact_opt_out: 1, ads_opt_out: 0 }); // رسايل بس — العلم الأصلي رسايل
  });

  it('الملء الرجعي لمالك/إدارة بس: دور المبيعات 403 (R2)', async () => {
    const r = await req('POST', '/families/backfill-opt-out-suppression', 'sales', {});
    expect(r.status).toBe(403);
  });

  it('كارتان ممنوعان بنفس الإيميل في نفس التشغيلة ← الهوية المشتركة بتتعدّ مرة واحدة (N1)', async () => {
    const a = await createCard('+12125550240', { email: 'fake.shared@example.test' });
    const b = await createCard('+12125550241', { email: 'fake.shared@example.test' });
    expect((await optOut(a.family.id, a.family.updated_at)).status).toBe(200);
    expect((await optOut(b.family.id, b.family.updated_at)).status).toBe(200);
    // شيل الكبت عشان الملء يعيد كتابته (محاكاة كروت اتمنعت قبل السجل).
    await env.DB.prepare('DELETE FROM opt_out_suppression').run();
    const r = await req('POST', '/families/backfill-opt-out-suppression', 'admin', {});
    expect(r.status).toBe(200);
    // هويات جديدة: رقم أ + إيميل + رقم ب = 3؛ الإيميل المشترك في الكارت التاني skipped.
    expect(r.json).toMatchObject({ rows: 3, skipped: 1 });
  });

  it('كارت ممنوع بلا هوية قابلة للتجزئة بيتعدّ unhashable في ناتج الملء (N4)', async () => {
    const c = await createCard('+12125550260', { email: 'fake.unhash@example.test' });
    expect((await optOut(c.family.id, c.family.updated_at)).status).toBe(200);
    await env.DB.prepare('DELETE FROM opt_out_suppression').run();
    // شيل كل هوياته: بلا أرقام وبلا إيميل — والعلم مفروض يدويًا.
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1').bind(c.family.id).run();
    await env.DB.prepare('UPDATE families SET email = NULL, contact_opt_out = 1, portal_auth_version = portal_auth_version + 1 WHERE id = ?1').bind(c.family.id).run();
    const r = await req('POST', '/families/backfill-opt-out-suppression', 'admin', {});
    expect(r.status).toBe(200);
    expect((r.json as { unhashable: number }).unhashable).toBe(1);
  });

  it('كارت مخفي متعلّم عليه المنع قبل التشديد بيتعدّ كغير قابل للاسترجاع', async () => {
    const x = await createCard('+12125550211', { email: 'fake.gone@example.test' });
    await env.DB.prepare("UPDATE families SET contact_opt_out = 1, anonymized_at = ?2, parent_name = NULL, email = NULL, state_city = NULL, notes = NULL, next_step = '[REDACTED]', priority_suggested_reason = NULL, portal_auth_version = portal_auth_version + 1 WHERE id = ?1").bind(x.family.id, new Date().toISOString()).run();
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1').bind(x.family.id).run();
    const r = await req('POST', '/families/backfill-opt-out-suppression', 'admin', {});
    expect(r.status).toBe(200);
    expect((r.json as { unrecoverable_anonymized: number }).unrecoverable_anonymized).toBe(1);
    expect((r.json as { rows: number }).rows).toBe(0);
  });
});

describe('تشديدات مراجعة م112 (بحث مزدوج عن صفوف التطبيع القديم)', () => {
  it('صف اتكتب بالتطبيع القديم (جيميل بالنقط) بيمسك كارت جديد بنفس الصيغة المنقطة (N1 جزء ٨)', async () => {
    // محاكاة صف pre-جزء-٨: hash الإيميل زي ما اتكتب (بالنقط) من غير تكنية.
    // الاتجاه المحسوس: الشخص بيرجع يكتب نفس إيميله المنقط — البحث المزدوج بيمسكه.
    const legacy = await sha256Hex(normalizeEmail('fake.legacy.dotted@gmail.com')!);
    await env.DB.prepare("INSERT INTO opt_out_suppression (id, channel, identity_kind, identity_hash, family_id, reason, created_at, created_by) VALUES (?1, 'messages', 'email', ?2, NULL, 'opt_out', ?3, 'user:u_admin')")
      .bind(crypto.randomUUID(), legacy, new Date().toISOString()).run();
    const c = await createCard('+12125550250', { email: 'fake.legacy.dotted@gmail.com' }); // نفس الصيغة المنقطة
    expect(await flags(c.family.id)).toMatchObject({ contact_opt_out: 1, ads_opt_out: 0 });
  });

  it('الرفع بيغطي صف التطبيع القديم كمان (بحث مزدوج في الرفع)', async () => {
    const legacy = await sha256Hex(normalizeEmail('fake.legacy.lift@gmail.com')!);
    await env.DB.prepare("INSERT INTO opt_out_suppression (id, channel, identity_kind, identity_hash, family_id, reason, created_at, created_by) VALUES (?1, 'messages', 'email', ?2, NULL, 'opt_out', ?3, 'user:u_admin')")
      .bind(crypto.randomUUID(), legacy, new Date().toISOString()).run();
    const c = await createCard('+12125550251', { email: 'fake.legacy.lift@gmail.com' }); // نفس الصيغة المنقطة بتمسك بالبحث المزدوج
    expect((await flags(c.family.id))?.contact_opt_out).toBe(1);
    const r = await req('POST', `/families/${c.family.id}/opt-out`, 'admin', { opt_out: false, expected_updated_at: await fresh(c.family.id), evidence: 'رسالة واتساب من ولي الأمر بطلب استئناف التواصل (لقطة محفوظة)' });
    expect(r.status).toBe(200);
    const row = await env.DB.prepare('SELECT lifted_at FROM opt_out_suppression WHERE identity_hash = ?1').bind(legacy).first<{ lifted_at: string | null }>();
    expect(row?.lifted_at).toBeTruthy();
    const c2 = await createCard('+12125550252', { email: 'fake.legacy.lift@gmail.com' }); // الصيغة المنقطة نفسها بقت مفتوحة
    expect((await flags(c2.family.id))?.contact_opt_out).toBe(0);
  });
});

describe('تشديدات مراجعة م112 (F3a: تناظر الإعلانات)', () => {
  it('كارت ممنوع إعلانيًا واتضافله رقم جديد ← الرقم بينكتب في كبت الإعلانات (عكس S8)', async () => {
    const c = await createCard('+12125550220', { email: 'fake.adsflag@example.test' });
    expect((await optOut(c.family.id, c.family.updated_at, { channel: 'ads' })).status).toBe(200);
    const before = (await supRows()).results.length;
    const adsBefore = (await supRows()).results.filter((r) => r.channel === 'ads').length;
    expect((await req('POST', `/families/${c.family.id}/contacts`, 'admin', { phone: '+12125550221', relation: 'father' })).status).toBe(201);
    const rows = (await supRows()).results;
    expect(rows.length).toBe(before + 1);
    expect(rows.filter((r) => r.channel === 'ads').length).toBe(adsBefore + 1); // الصف الجديد في قناة الإعلانات فعلًا (N3)
    const [newId] = await suppressionIdentities({ phones: ['+12125550221'] });
    expect(rows.find((r) => r.identity_hash === newId!.hash)?.channel).toBe('ads');
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1 AND phone_e164 = ?2').bind(c.family.id, '+12125550221').run();
    const c2 = await createCard('+12125550221', { email: 'fake.other2@example.test' });
    expect(await flags(c2.family.id)).toMatchObject({ contact_opt_out: 0, ads_opt_out: 1 });
  });
});

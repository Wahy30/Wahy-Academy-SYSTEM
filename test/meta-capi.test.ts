// معيار تمام المرحلة ٣ (TASKS.md): إرسال التحويلات CAPI من handler بعد الطلب + idempotency + سجل نتائج + تنبيه،
// والجماهير (المدفوعين + الحاليين) مع احترام opt-out. كل البيانات وهمية (أرقام 555). مفيش شبكة: ميتا بتتحقن وهمي.
import { env } from 'cloudflare:test';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runOutbox } from '../src/worker/outbox';
import { runJobs } from '../src/worker/jobs';
import { runEvery5m, runDaily } from '../src/worker/cron';
import { b64url, sha256Hex } from '../src/shared/crypto';
import { ulid } from '../src/shared/ulid';
import { setMetaCapiFetcher } from '../src/modules/meta/capi';
import { suppressionIdentities } from '../src/modules/families/opt-out';
import { LEDGER_UPSERT_SQL, PENDING_IF_SUPPRESSED_SQL } from '../src/modules/meta/capi';
import migration0126 from '../migrations/0126_meta_pending_removals_status_reconcile.sql?raw';
import migration0124 from '../migrations/0124_meta_pending_removals_status.sql?raw';
import migration0123 from '../migrations/0123_meta_pending_removals_unique.sql?raw';
import { buildCapiEvent } from '../src/integrations/meta-capi';
import { createCard, frt, n, req as baseReq, resetFamilies } from './support/families-harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';

const key = b64url(new Uint8Array(32).fill(51));
const local: Env = { ...env, APP_ENV: 'local', INTEGRATION_ENC_KEY: key };
const req = (method: string, path: string, role: Role | null, body?: unknown) => baseReq(method, path, role, body, local);
const calls: { url: string; auth: string | null; body: any }[] = [];
// الافتراضي بيرد بتأكيد مطابق للدفعة الفعلية (num_received = عدد الصفوف) — وفاء مع فحص التأكيد الصارم (مراجعة 28 H2).
const defaultReply = () => (url: string) => {
  const lastBody = calls[calls.length - 1]?.body;
  const rows = Array.isArray(lastBody?.payload?.data) ? lastBody.payload.data.length : 0;
  return new Response(JSON.stringify(
    url.includes('/events') ? { events_received: 1, fbtrace_id: 'trace-fake' }
    : url.includes('usersreplace') || url.endsWith('/users') ? { num_received: rows }
    : { id: '987654321' }), { status: 200 });
};
let reply: (url: string) => Response | Promise<Response> = defaultReply();
let phoneSeq = 400;

const settle = async () => { for (let i = 0; i < 16; i++) { await runOutbox(local, frt, new Date()); await runJobs(local, frt, new Date(), 20); } };
async function emit(name: string, payload: unknown, at = new Date().toISOString()) {
  await env.DB.prepare(`INSERT INTO events (id, name, payload_json, emitted_by, at, status, attempts, updated_at) VALUES (?1, ?2, ?3, 'test', ?4, 'pending', 0, ?4)`)
    .bind(ulid(), name, JSON.stringify(payload), at).run();
}
async function family(opts: { ad?: boolean; email?: string } = {}) {
  const phone = '+1212555' + String(++phoneSeq).padStart(4, '0');
  const c = await createCard(phone, { email: opts.email ?? `fake${phoneSeq}@Example.test` });
  if (opts.ad !== false) {
    const at = new Date().toISOString();
    await env.DB.prepare(`INSERT INTO ads_attribution (id, family_id, ctwa_clid, campaign_id, adset_id, ad_id, ad_account, clicked_at, touch, created_at, updated_at) VALUES (?1, ?2, ?3, '111', '222', '333', 'usd', ?4, 'first', ?4, ?4)`)
      .bind(ulid(), c.family.id, 'clid-' + phoneSeq, at).run();
  }
  return { id: c.family.id, phone, email: `fake${phoneSeq}@example.test` };
}
async function payment(familyId: string, amount = 12000, currency = 'USD') {
  const id = ulid(), at = new Date().toISOString(), h = async (s: string) => sha256Hex(s);
  await env.DB.prepare(`INSERT INTO payments (id, family_id, kind, amount, currency, paid_at, idempotency_key_hash, request_hash, created_at, updated_at) VALUES (?1, ?2, 'payment', ?3, ?4, ?5, ?6, ?7, ?5, ?5)`)
    .bind(id, familyId, amount, currency, at, await h('idem' + id), await h('req' + id)).run();
  return id;
}
const connect = (over: Record<string, unknown> = {}) => req('POST', '/meta/capi', 'owner', { access_token: 'fake-capi-token-123', dataset_id: '987654321', waba_id: '555000111', capi_enabled: true, ...over });
const sendRun = async () => { await runEvery5m(local, frt, new Date()); await runJobs(local, frt, new Date(), 20); };
const eventCalls = () => calls.filter((c) => c.url.endsWith('/events'));

beforeAll(async () => { await resetFamilies(); });
beforeEach(async () => {
  calls.length = 0;
  await env.DB.batch(['meta_events', 'meta_audience_runs', 'meta_capi_credentials', 'meta_audience_members', 'meta_pending_removals', 'jobs', 'event_handlers_done', 'events'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  await env.DB.prepare("DELETE FROM tasks WHERE type_key = 'system_alert'").run();
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network forbidden'));
  setMetaCapiFetcher(async (url, init) => { calls.push({ url, auth: new Headers(init.headers).get('authorization'), body: init.body ? JSON.parse(String(init.body)) : null }); return reply(url); });
});
afterEach(() => {
  setMetaCapiFetcher(undefined);
  reply = defaultReply();
  try { expect(globalThis.fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); }
});

describe('ربط CAPI من الإعدادات (قاعدة v2.3)', () => {
  it('المالك بس، والتوكن مبيرجعش أبدًا، والاختبار job بعد الطلب', async () => {
    expect((await req('POST', '/meta/capi', 'admin', { access_token: 'x'.repeat(12), dataset_id: '1' })).status).toBe(403);
    expect((await req('GET', '/meta/capi', 'marketing')).status).toBe(403);
    const r = await connect();
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.json)).not.toContain('fake-capi-token-123');
    expect(r.json).toMatchObject({ configured: true, has_token: true, dataset_id: '987654321', capi_enabled: true, ads_only: true });
    const stored = await env.DB.prepare('SELECT token_ciphertext FROM meta_capi_credentials').first<{ token_ciphertext: string }>();
    expect(stored!.token_ciphertext.startsWith('v1.')).toBe(true);
    expect(stored!.token_ciphertext).not.toContain('fake-capi-token');
    // تعديل من غير توكن جديد بيحتفظ بالقديم (إعادة تشفير بالـ revision الجديد).
    expect((await req('POST', '/meta/capi', 'owner', { test_event_code: 'TEST123' })).json.test_event_code).toBe('TEST123');
    const t = await req('POST', '/meta/capi/test', 'owner', {});
    expect(t.status).toBe(202);
    // الاختبار بيشتغل بعد الرد (waitUntil) — مش جوه الطلب نفسه.
    await runJobs(local, frt, new Date(), 5);
    expect(calls[0]!.url).toContain('/987654321?fields=id');
    expect(calls[0]!.auth).toBe('Bearer fake-capi-token-123');
    expect((await req('GET', '/meta/capi', 'owner')).json.test_status).toBe('connected');
  });
});

describe('إرسال التحويلات', () => {
  it('الأحداث الأربعة بتتسجل مرة واحدة حتى لو الحدث اتعاد، وبتتبعت مشفرة من غير أي بيانات طفل', async () => {
    await connect();
    const f = await family();
    const trial = ulid(), pay = await payment(f.id, 15000, 'USD');
    for (let i = 0; i < 2; i++) {
      await emit('family.qualified', { familyId: f.id });
      await emit('trial.booked', { trialId: trial, familyId: f.id, childId: ulid(), teacherId: ulid(), startsAt: new Date().toISOString() });
      await emit('trial.attended', { trialId: trial, familyId: f.id });
      await emit('payment.recorded', { paymentId: pay, familyId: f.id, amountMinor: 15000, currency: 'USD' });
    }
    await settle();
    expect(await n('SELECT COUNT(*) AS n FROM meta_events WHERE family_id = ?1', f.id)).toBe(4);
    expect(eventCalls()).toHaveLength(0); // الـ handler بيكتب في الطابور بس

    await sendRun();
    expect(eventCalls()).toHaveLength(1);
    const data = eventCalls()[0]!.body.data as any[];
    expect(data.map((e) => e.event_name).sort()).toEqual(['CompleteRegistration', 'Purchase', 'QualifiedLead', 'Schedule']);
    const ph = await sha256Hex(f.phone.slice(1)), em = await sha256Hex(f.email);
    for (const e of data) {
      expect(Object.keys(e).sort()).toEqual([...(e.custom_data ? ['custom_data'] : []), 'action_source', 'event_id', 'event_name', 'event_time', 'messaging_channel', 'user_data'].sort());
      expect(e.user_data).toEqual({ em: [em], ph: [ph], ctwa_clid: expect.stringMatching(/^clid-/), whatsapp_business_account_id: '555000111' });
      expect(e.action_source).toBe('business_messaging');
    }
    expect(data.find((e) => e.event_name === 'Purchase').custom_data).toEqual({ value: 150, currency: 'USD' });
    const raw = JSON.stringify(eventCalls()[0]!.body);
    expect(raw).not.toContain(f.phone); expect(raw).not.toContain('fake' + phoneSeq); expect(raw).not.toMatch(/child|student|birth|teacher/i);
    expect(await n("SELECT COUNT(*) AS n FROM meta_events WHERE family_id = ?1 AND status = 'sent' AND trace_id = 'trace-fake'", f.id)).toBe(4);

    // إعادة الحدث بعد الإرسال + تشغيل تاني ← مفيش إرسال تاني لنفس الدفعة.
    await emit('payment.recorded', { paymentId: pay, familyId: f.id, amountMinor: 15000, currency: 'USD' });
    await settle(); await sendRun();
    expect(eventCalls()).toHaveLength(1);
    // دفعة تانية لنفس الأسرة ← Purchase جديد بس.
    const pay2 = await payment(f.id, 9000, 'USD');
    await emit('payment.recorded', { paymentId: pay2, familyId: f.id, amountMinor: 9000, currency: 'USD' });
    await settle(); await sendRun();
    expect(eventCalls()).toHaveLength(2);
    expect(eventCalls()[1]!.body.data.map((e: any) => e.event_name)).toEqual(['Purchase']);
  });

  it('الأسرة اللي مش جاية من إعلان، وopt-out، والمتخفية ← بتتخطى بسبب، ومفيش إرسال', async () => {
    await connect();
    const organic = await family({ ad: false }), out = await family(), anon = await family();
    await env.DB.prepare('UPDATE families SET contact_opt_out = 1 WHERE id = ?1').bind(out.id).run();
    for (const f of [organic, out, anon]) await emit('family.qualified', { familyId: f.id });
    await settle();
    await env.DB.prepare("UPDATE families SET anonymized_at = ?2 WHERE id = ?1").bind(anon.id, new Date().toISOString()).run();
    await emit('family.anonymized', { familyId: anon.id });
    await settle(); await sendRun();
    expect(eventCalls()).toHaveLength(0);
    const rows = (await env.DB.prepare('SELECT family_id, status, skip_reason FROM meta_events').all<any>()).results;
    expect(Object.fromEntries(rows.map((r) => [r.family_id, r.skip_reason]))).toEqual({ [organic.id]: 'not_from_ad', [out.id]: 'opt_out', [anon.id]: 'family_anonymized' });
  });

  it('builder: من غير ctwa_clid بيتبعت system_generated من غير messaging_channel', () => {
    const e = buildCapiEvent({ eventId: 'x', eventName: 'QualifiedLead', eventTime: new Date(0), em: 'a', ph: null, ctwaClid: null, wabaId: '1', valueMinor: null, currency: null });
    expect(e).toEqual({ event_name: 'QualifiedLead', event_time: 0, event_id: 'x', action_source: 'system_generated', user_data: { em: ['a'] } });
  });

  it('الربط مقفول ← الأحداث بتستنى؛ التوكن اترفض ← failed + تنبيه مرة واحدة، و«إعادة إرسال الفاشل» بترجعها', async () => {
    await connect({ capi_enabled: false });
    const f = await family();
    await emit('family.qualified', { familyId: f.id });
    await settle(); await sendRun();
    expect(eventCalls()).toHaveLength(0);
    expect(await n("SELECT COUNT(*) AS n FROM meta_events WHERE status = 'queued'")).toBe(1);

    await req('POST', '/meta/capi', 'owner', { capi_enabled: true });
    reply = () => new Response(JSON.stringify({ error: { code: 190, message: 'expired' } }), { status: 400 });
    await sendRun();
    expect(await n("SELECT COUNT(*) AS n FROM meta_events WHERE status = 'failed' AND last_error = 'unauthorized'")).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert' AND dedupe_key LIKE 'meta_capi_failed:%'")).toBe(1);

    reply = () => new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
    expect((await req('POST', '/meta/capi/retry', 'owner', {})).status).toBe(202);
    await runJobs(local, frt, new Date(), 20);
    expect(await n("SELECT COUNT(*) AS n FROM meta_events WHERE status = 'sent'")).toBe(1);
  });

  it('فشل مؤقت (٥٠٠) ← بيفضل في الطابور بموعد إعادة، ومبيطلعش تنبيه', async () => {
    await connect();
    const f = await family();
    await emit('family.qualified', { familyId: f.id });
    await settle();
    reply = () => new Response('{}', { status: 503 });
    await sendRun();
    const r = await env.DB.prepare('SELECT status, attempts, next_attempt_at FROM meta_events').first<any>();
    expect(r).toMatchObject({ status: 'queued', attempts: 1 });
    expect(Date.parse(r.next_attempt_at)).toBeGreaterThan(Date.now());
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert'")).toBe(0);
  });

  it('دمج كارتين ← سطور المصدر بتتنقل للكارت النهائي، والتأهيل مبيتكررش', async () => {
    const a = await family(), b = await family({ ad: false });
    await emit('family.qualified', { familyId: b.id });
    await settle();
    await env.DB.prepare('UPDATE families SET merged_into_id = ?2, deleted_at = ?3 WHERE id = ?1').bind(b.id, a.id, new Date().toISOString()).run();
    await emit('family.merged', { targetFamilyId: a.id, sourceFamilyId: b.id });
    await emit('family.qualified', { familyId: a.id });
    await settle();
    expect(await n("SELECT COUNT(*) AS n FROM meta_events WHERE family_id = ?1 AND event_key = 'qualified' AND deleted_at IS NULL", a.id)).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM meta_events WHERE family_id = ?1', b.id)).toBe(0);
  });

  it('التأهيل قبل الدمج ← سطر المصدر المكرر مابيتكررش عند النهائي', async () => {
    const a = await family(), b = await family({ ad: false });
    await emit('family.qualified', { familyId: b.id });
    await settle();
    await emit('family.qualified', { familyId: a.id });
    await settle();
    await env.DB.prepare('UPDATE families SET merged_into_id = ?2, deleted_at = ?3 WHERE id = ?1').bind(b.id, a.id, new Date().toISOString()).run();
    await emit('family.merged', { targetFamilyId: a.id, sourceFamilyId: b.id });
    await settle();
    expect(await n("SELECT COUNT(*) AS n FROM meta_events WHERE family_id = ?1 AND event_key = 'qualified' AND deleted_at IS NULL", a.id)).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM meta_events WHERE family_id = ?1 AND deleted_at IS NULL", b.id)).toBe(0);
  });
});

describe('الجماهير', () => {
  it('المدفوعين بس (من غير opt-out ولا متخفي)، مشفرين، في session استبدال واحدة', async () => {
    await connect({ paid_audience_id: '700000001', current_audience_id: '700000002' });
    const paid = await family({ ad: false }), paidOut = await family({ ad: false }), notPaid = await family({ ad: false });
    await payment(paid.id); await payment(paidOut.id);
    await env.DB.prepare('UPDATE families SET contact_opt_out = 1 WHERE id = ?1').bind(paidOut.id).run();
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await runJobs(local, frt, new Date(), 20);
    const c = calls.filter((x) => x.url.includes('usersreplace'));
    expect(c).toHaveLength(1);
    expect(c[0]!.url).toContain('/700000001/usersreplace');
    const allPaid = (await env.DB.prepare(`SELECT COUNT(DISTINCT p.family_id) AS n FROM payments p JOIN families f ON f.id = p.family_id WHERE f.contact_opt_out = 0 AND f.anonymized_at IS NULL AND f.merged_into_id IS NULL AND p.kind = 'payment'`).first<{ n: number }>())!.n;
    expect(c[0]!.body.payload.schema).toEqual(['EMAIL', 'PHONE']);
    expect(c[0]!.body.payload.data).toHaveLength(allPaid);
    expect(c[0]!.body.payload.data).toContainEqual([await sha256Hex(paid.email), await sha256Hex(paid.phone.slice(1))]);
    const raw = JSON.stringify(c[0]!.body);
    expect(raw).not.toContain(await sha256Hex(paidOut.email)); expect(raw).not.toContain(await sha256Hex(notPaid.email)); expect(raw).not.toContain(paid.email);
    expect(c[0]!.body.session).toMatchObject({ batch_seq: 1, last_batch_flag: true });
    expect((await req('GET', '/meta/capi', 'owner')).json.audiences).toEqual([expect.objectContaining({ key: 'paid', status: 'done', families_sent: allPaid })]);
  });

  it('كارتان غير مدمجين بنفس الإيميل: منع واحد إعلانيًا بيمنع رفع الهوية المشتركة وقت الإرسال (مراجعة 28 H1)', async () => {
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    const b = await family({ ad: false, email: a.email }); // نفس الإيميل بالظبط — والتطبيع بيطبقه مسار الإنشاء
    await payment(a.id); await payment(b.id);
    const atA = (await env.DB.prepare('SELECT updated_at FROM families WHERE id = ?1').bind(a.id).first<{ updated_at: string }>())!.updated_at;
    expect((await req('POST', `/families/${a.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: atA })).status).toBe(200);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await runJobs(local, frt, new Date(), 20);
    const c = calls.filter((x) => x.url.includes('usersreplace'));
    expect(c).toHaveLength(1);
    const raw = JSON.stringify(c[0]!.body);
    expect(raw).not.toContain(await sha256Hex(a.email)); // الهوية المكبوتة إعلانيًا مترفعتش من الكارت التاني
    // وسجل الجمهور مفيهوش عضو جديد للهوية دي
    const emHash = await sha256Hex(a.email);
    expect(await n('SELECT COUNT(*) AS n FROM meta_audience_members WHERE em_hash = ?1 AND removed_at IS NULL', emHash)).toBe(0);
  });

  it('كارتان بنفس الرقم (اتحرر من الأول): منع الأول إعلانيًا بيمنع رفع الرقم من التاني (مراجعة 28 H1)', async () => {
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    const atA = (await env.DB.prepare('SELECT updated_at FROM families WHERE id = ?1').bind(a.id).first<{ updated_at: string }>())!.updated_at;
    expect((await req('POST', `/families/${a.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: atA })).status).toBe(200);
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1').bind(a.id).run(); // حرّر الرقم
    const b = await createCard(a.phone, { email: 'fake.b.phone@example.test' });
    await payment(b.family.id);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await runJobs(local, frt, new Date(), 20);
    const raw = JSON.stringify(calls.filter((x) => x.url.includes('usersreplace')).map((x) => x.body));
    expect(raw).not.toContain(await sha256Hex(a.phone.slice(1))); // الرقم المكبوت مترفعش من الكارت التاني
  });

  it('كارتان بنفس الإيميل بصيغة مختلفة (نقط جيميل): المنع بيمسك المتغير المكنّى وقت الإرسال (مراجعة 28 H1)', async () => {
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false, email: 'fake.dotted.shared@gmail.com' });
    const b = await family({ ad: false, email: 'fakedottedshared@gmail.com' }); // نفس الشخص بتكنية جيميل
    await payment(a.id); await payment(b.id);
    const atA = (await env.DB.prepare('SELECT updated_at FROM families WHERE id = ?1').bind(a.id).first<{ updated_at: string }>())!.updated_at;
    expect((await req('POST', `/families/${a.id}/opt-out`, 'admin', { opt_out: true, channel: 'ads', expected_updated_at: atA })).status).toBe(200);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await runJobs(local, frt, new Date(), 20);
    const raw = JSON.stringify(calls.filter((x) => x.url.includes('usersreplace')).map((x) => x.body));
    expect(raw).not.toContain(await sha256Hex('fakedottedshared@gmail.com')); // الصيغة المكنّاة مترفعتش
  });
});

describe('إزالة أعضاء الجمهور (خصوصية)', () => {
  const hex64 = (seed: number) => seed.toString(16).padStart(64, '0');
  const member = async (audId: string, seed: number, over: Record<string, unknown> = {}) => {
    const at = new Date(Date.now() - 86400000).toISOString();
    await env.DB.prepare(`INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at)
      VALUES (?1, ?2, 'paid', ?3, ?4, ?5, ?6, ?6, ?6, ?6)`).bind(audId, hex64(seed), hex64(seed + 1000), hex64(seed + 2000), 'fam_' + seed, at).run();
  };
  const removed = (audId: string) => n('SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = ?1 AND removed_at IS NOT NULL', audId);
  const delCalls = () => calls.filter((x) => x.url.endsWith('/users'));
  const bulk = async (audId: string, count: number, opts: { stale?: boolean; off: number; removed?: boolean }) => {
    const at = new Date(Date.now() - (opts.stale === false ? 0 : 86400000)).toISOString();
    for (let done = 0; done < count; done += 900) {
      const n = Math.min(900, count - done);
      await env.DB.prepare(`WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM seq WHERE i < ?3)
        INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, removed_at, created_at, updated_at)
        SELECT ?1, printf('%064d', i + ?4), 'paid', printf('%064d', i + ?4 + 9000000), printf('%064d', i + ?4 + 9900000), 'bulk_' || (i + ?4), ?2, ?2, ${opts.removed ? '?2' : 'NULL'}, ?2, ?2 FROM seq`)
        .bind(audId, at, n, opts.off + done).run();
    }
  };
  const bulkEligible = async (count: number, off: number, withEmail = false) => { // أسر مستحقة (افتراضيًا من غير قنوات اتصال: بتحسب في الاستحقاق ومبتبعتش سطر)
    const at = new Date().toISOString();
    for (let done = 0; done < count; done += 900) {
      const n = Math.min(900, count - done);
      await env.DB.prepare(`WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM seq WHERE i < ?1)
        INSERT INTO families (id, email, source_key, next_step, next_step_at, assignee_id, created_at, updated_at)
        SELECT 'bulkfam_' || (i + ?2), ${withEmail ? "printf('bulk%d@example.test', i + ?2)" : 'NULL'}, 'bulk', 'x', ?3, (SELECT id FROM users LIMIT 1), ?3, ?3 FROM seq`).bind(n, off + done, at).run();
      await env.DB.prepare(`WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM seq WHERE i < ?1)
        INSERT INTO payments (id, family_id, kind, amount, currency, paid_at, idempotency_key_hash, request_hash, created_at, updated_at)
        SELECT 'bulkpay_' || (i + ?2), 'bulkfam_' || (i + ?2), 'payment', 1000, 'USD', ?3, printf('%064x', i + ?2), printf('%064x', i + ?2 + 500000), ?3, ?3 FROM seq`)
        .bind(n, off + done, '2026-01-01T00:00:00.000Z').run();
    }
  };
  const syncedMembers = async (audId: string, count: number, off: number) => { // أسر مستحقة بإيميلات + سطور سجل مطابقة — المزامنة بتحدّثها فمبتدخلش في المعلّقين
    await bulkEligible(count, off, true);
    const at = new Date(Date.now() - 86400000).toISOString();
    const stmts = [];
    for (let i = 1; i <= count; i++) { // الـ SQL بيعد من ١: نفس الترقيم
      const em = await sha256Hex(`bulk${off + i}@example.test`);
      const mh = await sha256Hex(em + ':');
      stmts.push(env.DB.prepare(`INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at)
        VALUES (?1, ?2, 'paid', ?3, NULL, ?4, ?5, ?5, ?5, ?5)`).bind(audId, mh, em, 'bulkfam_' + (off + i), at));
    }
    for (let i = 0; i < stmts.length; i += 400) await env.DB.batch(stmts.slice(i, i + 400));
  };
  const wipeFamilies = async () => { // عزل اختبارات الحدود: سلسلة الاختبارات بتشارك قاعدة واحدة — مسح ناعم عشان الـ FK
    await env.DB.prepare("UPDATE families SET deleted_at = ?1, updated_at = ?1 WHERE deleted_at IS NULL AND anonymized_at IS NULL").bind(new Date().toISOString()).run();
  };

  it('R1: ٨٠٠ قديم + ٨٠٠ مستحق جديد — الإيقاف مش بيتغطى بالاستحقاق الجديد: صفر نداء ميتا وreview_required', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await bulk('700000001', 800, { off: 9500000 }); // أعضاء سجل قدامى (هاشات مالهاش أسر)
    await bulkEligible(800, 9700000, true); // أسر مستحقة جديدة بإيميلات من غير سطور سجل
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(calls.filter((x) => x.url.includes('usersreplace') || x.url.endsWith('/users') || x.url.endsWith('/events'))).toHaveLength(0); // R1-05: صفر نداء تعديل لميتا على الإطلاق (usersreplace/DELETE users/events)
    const run = await env.DB.prepare("SELECT status, error FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'failed', error: 'review_required' });
    await env.DB.prepare("UPDATE families SET deleted_at = ?1, updated_at = ?1 WHERE id LIKE 'bulkfam_9700%' AND deleted_at IS NULL").bind(new Date().toISOString()).run(); // إخلاء الـ ٨٠٠ بس: الاختبارات اللي بعدها بتعتمد على أسر الاختبارات الأقدم (قاعدة مشتركة)
  });

  it('audit-29 م٨: الصفحة الأخيرة كلها مكبوتة ← آخر نداء فعلي بيتبعت last=true بتسلسل متصل (مفيش جلسة مفتوحة)', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await bulkEligible(202, 6000000, true); // الصفحة الأولى ٢٠٠ مستحق، التانية ٢ مكبوتين إعلانيًا
    for (const i of [201, 202]) {
      for (const idn of await suppressionIdentities({ email: `bulk${6000000 + i}@example.test` })) {
        await env.DB.prepare(`INSERT INTO opt_out_suppression (id, channel, identity_kind, identity_hash, family_id, reason, created_at, created_by) VALUES (?1, 'ads', ?2, ?3, NULL, 'opt_out', ?4, 'test')`).bind(ulid(), idn.kind, idn.hash, new Date().toISOString()).run();
      }
    }
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    const c = calls.filter((x) => x.url.includes('usersreplace'));
    expect(c.length).toBe(1);
    expect(c[0]!.body.payload.data).toHaveLength(200);
    expect(c[0]!.body.session).toMatchObject({ batch_seq: 1, last_batch_flag: true });
    await wipeFamilies();
    await env.DB.prepare('DELETE FROM opt_out_suppression').run();
  });

  it('مفيش مستحقين خالص ← الأعضاء القدامى بيتشالوا بـ DELETE، ومفيش usersreplace فاضي', async () => {
    await connect({ paid_audience_id: '700000001' });
    for (let i = 1; i <= 3; i++) await member('700000001', i);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    for (const c of calls.filter((x) => x.url.includes('usersreplace'))) expect(c.body.payload.data.length).toBeGreaterThan(0); // ممنوع استبدال فاضي أبدًا
    expect(delCalls()).toHaveLength(1);
    const gone1 = delCalls()[0]!.body.payload.data.map((r: string[]) => r[0]);
    for (const i of [1, 2, 3]) expect(gone1).toContain(hex64(i + 1000));
    expect(await removed('700000001')).toBe(3);
    const run = await env.DB.prepare("SELECT status, removed_count FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'empty', removed_count: 3 }); // empty مش done: صفر مستحقين = صفر إرسال (الإزالات لسه بتتسجل) — التصحيح بعد ما R1 بقى بيعزل الأسر فعلًا
  });

  it('استحقاق جزئي: المستحق بيتبعت، والباقي بس بيتشال', async () => {
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    const em = await sha256Hex(a.email), ph = await sha256Hex(a.phone.slice(1));
    const at = new Date(Date.now() - 86400000).toISOString();
    await env.DB.prepare(`INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at)
      VALUES ('700000001', ?1, 'paid', ?2, ?3, ?4, ?5, ?5, ?5, ?5)`).bind(await sha256Hex(em + ':' + ph), em, ph, a.id, at).run();
    await member('700000001', 11); await member('700000001', 12);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(calls.filter((x) => x.url.includes('usersreplace'))).toHaveLength(1);
    expect(delCalls()).toHaveLength(1);
    const gone = delCalls()[0]!.body.payload.data.map((r: string[]) => r[0]);
    expect(gone).toContain(hex64(1011)); expect(gone).toContain(hex64(1012));
    expect(gone).not.toContain(em);
    expect(await removed('700000001')).toBe(2);
    const run = await env.DB.prepare("SELECT status, removed_count, preflight_active_count FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'done', removed_count: 2, preflight_active_count: 3 }); // اللقطة اتخزنت وقت الفحص (R1-02)
  });

  const manualRun = async (stale: number) => { // تشغيل يدوي عند مرحلة الإزالة بلقطة فحص 170 — محاكاة تضخم المقام بإدخالات التشغيل
    const startedAt = new Date(Date.now() - 3600000).toISOString();
    const runId = ulid(), jobId = 'job_' + ulid();
    await env.DB.prepare(`INSERT INTO meta_audience_runs (id, audience_key, audience_id, job_id, session_id, status, families_sent, started_at, preflight_active_count, created_at, updated_at) VALUES (?1, 'paid', '700000001', ?2, 7, 'running', 80, ?3, 170, ?3, ?3)`).bind(runId, jobId, startedAt).run();
    await env.DB.prepare(`INSERT INTO jobs (id, type, payload_json, cursor, status, attempts, created_at, updated_at) VALUES (?1, 'meta.audienceSync', ?2, 'rem:', 'queued', 0, ?3, ?3)`).bind(jobId, JSON.stringify({ run_id: runId }), new Date().toISOString()).run();
    await bulk('700000001', stale, { off: 8800000 }); // معلقين (last_sent_at أقدم من بداية التشغيل)
    await bulk('700000001', 400, { stale: false, off: 8900000 }); // "اتبعتوا في التشغيل" — المقام الحالي 490+
    await runJobs(local, frt, new Date(), 5);
    return env.DB.prepare('SELECT status, error, removed_count FROM meta_audience_runs WHERE id = ?1').bind(runId).first<any>();
  };

  it('R1-02/H-02: مقام وقف الإزالة من لقطة الفحص (170) مش العدد المتضخم (490+) — 90 معلق × 2 > 170 ← وقف وصفر DELETE', async () => {
    await connect({ paid_audience_id: '700000001' });
    const run = await manualRun(90);
    expect(delCalls()).toHaveLength(0); // بالمقام المتضخم (490) كان هيكمل — اللقطة وقفته
    expect(run).toMatchObject({ status: 'failed', error: 'review_required' });
  });

  it('R1-02 ضابط موجب: نفس اللقطة (170) مع 80 معلق (160 ≤ 170) ← الإزالة بتكمل عادي', async () => {
    await connect({ paid_audience_id: '700000001' });
    const run = await manualRun(80);
    expect(delCalls().length).toBeGreaterThan(0);
    expect(await removed('700000001')).toBe(80);
    expect(run).toMatchObject({ status: 'done', removed_count: 80 });
  });

  it('فشل الإزالة المؤقت بيتراجع ويتعاد؛ الدائم ← run فاشلة والأعضاء مستنيين', async () => {
    await connect({ paid_audience_id: '700000001' });
    await member('700000001', 21);
    const okReply = reply;
    let failOnce = true, delTries = 0;
    reply = (url) => url.endsWith('/users') ? (++delTries && failOnce ? (failOnce = false, new Response('{"error":{"code":1,"is_transient":true}}', { status: 500 })) : okReply(url)) : okReply(url);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(delTries).toBeGreaterThanOrEqual(2); // المحاولة الفاشلة اتعادت بنفس الصفوف
    expect(await removed('700000001')).toBe(1);
    // غير قابل لإعادة المحاولة
    await member('700000001', 22);
    reply = (url) => url.endsWith('/users') ? new Response('{"error":{"code":190}}', { status: 400 }) : okReply(url);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    reply = okReply;
    const run = await env.DB.prepare("SELECT status, error FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run!.status).toBe('failed');
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = '700000001' AND member_hash = ?1 AND removed_at IS NULL").bind(hex64(22)).first<{ n: number }>()).toEqual({ n: 1 });
  });

  it('أكتر من صفحة إزالة: ٤٥٠ عضو (أقل من النص) ← ٣ مكالمات بالترتيب من غير تكرار', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await syncedMembers('700000001', 1550, 8000000); // الاستحقاق ١٥٥٠ من أصل ٢٠٠٠ ← الإزالة ٤٥٠ أقل من النص وأقل من ٥٠٠ فبتعدي
    await bulk('700000001', 450, { off: 100 });
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    const d = delCalls();
    expect(d.map((x) => x.body.payload.data.length)).toEqual([200, 200, 50]);
    const all = d.flatMap((x) => x.body.payload.data.map((r: string[]) => r[0]));
    expect(new Set(all).size).toBe(450);
    expect(await removed('700000001')).toBe(450);
  });

  it('وقف الأمان: إزالة كتلة ضخمة من السجل ← review_required من غير أي مكالمة حذف', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    for (let i = 1; i <= 600; i++) await member('700000001', i);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(delCalls()).toHaveLength(0);
    expect(await removed('700000001')).toBe(0);
    const run = await env.DB.prepare("SELECT status, error FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'failed', error: 'review_required' });
    const alerts = await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert' AND dedupe_key LIKE 'meta_audience_review_required:%'").first<{ n: number }>();
    expect(alerts!.n).toBe(1); // تنبيه مراجعة للمالك بيتسجل مرة واحدة
  });

  it('إعادة نفس المزامنة من غير تغيير ← مفيش مكالمات حذف', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    for (const i of [1, 2]) {
      expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
      await settle();
    }
    expect(delCalls()).toHaveLength(0);
  });

  it('opt-out لأسرة في الجمهور ← إزالة فورية بمكالمة واحدة من غير انتظار الأسبوع', async () => {
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(delCalls()).toHaveLength(0);
    const fresh = (await req('GET', `/families/${a.id}`, 'owner')).json.family;
    expect((await req('POST', `/families/${a.id}/opt-out`, 'owner', { opt_out: true, expected_updated_at: fresh.updated_at })).status).toBe(200);
    await settle();
    expect(delCalls()).toHaveLength(1);
    expect(delCalls()[0]!.body.payload.data).toEqual([[await sha256Hex(a.email), await sha256Hex(a.phone.slice(1))]]);
    expect(await removed('700000001')).toBe(1);
    const row = await env.DB.prepare("SELECT em_hash, ph_hash, removed_at FROM meta_audience_members WHERE audience_id = '700000001' AND family_id = ?1").bind(a.id).first<any>();
    expect(row!.removed_at).not.toBeNull();
    expect(row!.em_hash).toBeNull(); // H2: الـ hashes بتتمسح بعد تأكيد الإزالة
    expect(row!.ph_hash).toBeNull();
  });

  it('H1: أسرة مستحقة من غير أي قناة اتصال مبتزحش الـ family_id عن صاحبه', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false }), b = await family({ ad: false }), c = await family({ ad: false });
    await payment(a.id); await payment(b.id); await payment(c.id);
    await env.DB.prepare('UPDATE families SET email = NULL, portal_auth_version = portal_auth_version + 1 WHERE id = ?1').bind(b.id).run();
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1').bind(b.id).run(); // b مستحقة بس من غير إيميل ولا تليفون
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    const data = calls.filter((x) => x.url.includes('usersreplace')).flatMap((x) => x.body.payload.data as string[][]);
    expect(data).toHaveLength(2); // سطرين بس: a و c
    const rowA = await env.DB.prepare('SELECT family_id FROM meta_audience_members WHERE em_hash = ?1').bind(await sha256Hex(a.email)).first<{ family_id: string }>();
    const rowC = await env.DB.prepare('SELECT family_id FROM meta_audience_members WHERE em_hash = ?1').bind(await sha256Hex(c.email)).first<{ family_id: string }>();
    expect(rowA!.family_id).toBe(a.id);
    expect(rowC!.family_id).toBe(c.id); // قبل الإصلاح كان بياخد family_id بتاع b
  });

  it('حد الوقف ٥٠٠: ٥٠٠ من أصل ١٢٠٠ بيشتغل، ٥٠١ بيقف قبل أي مكالمة', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await syncedMembers('700000001', 700, 8100000);
    await bulk('700000001', 500, { off: 100 });
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(delCalls().map((x) => x.body.payload.data.length)).toEqual([200, 200, 100]);
    expect(await removed('700000001')).toBe(500);

    await wipeFamilies();
    await env.DB.prepare('DELETE FROM meta_audience_members').run();
    calls.length = 0;
    await syncedMembers('700000001', 699, 8200000);
    await bulk('700000001', 501, { off: 100 });
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(delCalls()).toHaveLength(0);
    expect(calls.filter((x) => x.url.includes('usersreplace'))).toHaveLength(0); // الفحص المبكر وقف قبل أي مكالمة إضافة كمان
    const run = await env.DB.prepare("SELECT status, error FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'failed', error: 'review_required' });
    expect(await removed('700000001')).toBe(0);
  });

  it('حد النص: ١٠٠ من أصل ٢٠٠ بيشتغل، ١٠١ بيقف', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await syncedMembers('700000001', 100, 8300000);
    await bulk('700000001', 100, { off: 100 });
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
        expect(delCalls()).toHaveLength(1);
    expect(await removed('700000001')).toBe(100);

    await wipeFamilies();
    await env.DB.prepare('DELETE FROM meta_audience_members').run();
    calls.length = 0;
    await syncedMembers('700000001', 99, 8400000);
    await bulk('700000001', 101, { off: 100 });
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(delCalls()).toHaveLength(0);
    const run = await env.DB.prepare("SELECT status, error FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'failed', error: 'review_required' });
  });

  it('المقام بتاع نسبة الوقف: الأعضاء النشطين بس، مش كل سطور السجل', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await bulk('700000001', 150, { off: 100, removed: true }); // ممسوحين من زمان — مبيتحسبوش في المقام
    await bulk('700000001', 100, { off: 10000 });
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    // ١٠٠ عضو نشط كلهم معلّقين ← ١٠٠٪ من النشطين (القاعدة القديمة على إجمالي ٢٥٠ كانت هتعدّي)
    const run = await env.DB.prepare("SELECT status, error FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'failed', error: 'review_required' });
    expect(delCalls()).toHaveLength(0);
  });

  it('M-1: التخفي بيشيل الأسرة وكل مصادرها المندمجة من الجمهور', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    const b = await family({ ad: false });
    const ta = (await req('GET', `/families/${a.id}`, 'owner')).json.family, tb = (await req('GET', `/families/${b.id}`, 'owner')).json.family;
    expect((await req('POST', `/families/${a.id}/merge`, 'owner', { source_family_id: b.id, expected_updated_at: ta.updated_at, source_expected_updated_at: tb.updated_at })).status).toBe(200);
    await settle();
    const at = new Date(Date.now() - 86400000).toISOString();
    await env.DB.prepare(`INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at)
      VALUES ('700000001', ?1, 'paid', ?2, ?3, ?4, ?5, ?5, ?5, ?5)`)
      .bind(hex64(777001), hex64(777002), hex64(777003), b.id, at).run(); // سطر قديم للمصدر (كان موجود قبل الدمج)
    await emit('family.anonymized', { familyId: a.id });
    await settle();
    expect(await removed('700000001')).toBe(2);
    const gone = delCalls().flatMap((x) => x.body.payload.data.map((r: string[]) => r[0]));
    expect(gone).toContain(hex64(777002)); // سطر المصدر اتشال كمان
  });

  it('S1c: أسرة بإيميل بس أو بتليفون بس ← الجانب الناقص فاضي في الإرسال و NULL في السجل', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const e = await family({ ad: false }), ph = await family({ ad: false });
    await payment(e.id); await payment(ph.id);
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id = ?1').bind(e.id).run(); // إيميل بس
    await env.DB.prepare('UPDATE families SET email = NULL, portal_auth_version = portal_auth_version + 1 WHERE id = ?1').bind(ph.id).run(); // تليفون بس
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    const data = calls.filter((x) => x.url.includes('usersreplace')).flatMap((x) => x.body.payload.data as string[][]);
    expect(data).toContainEqual([await sha256Hex(e.email), '']);
    expect(data).toContainEqual(['', await sha256Hex(ph.phone.slice(1))]);
    const rowE = await env.DB.prepare('SELECT ph_hash FROM meta_audience_members WHERE em_hash = ?1').bind(await sha256Hex(e.email)).first<any>();
    expect(rowE!.ph_hash).toBeNull();
  });

  it('S2b/S2c: hash مشترك بين أسرتين ← opt-out أي واحدة بيشيله، وتكرار الحدث مبيعملش حاجة', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const f1 = await family({ ad: false }), f2 = await family({ ad: false });
    await env.DB.prepare('UPDATE families SET email = ?2, portal_auth_version = portal_auth_version + 1 WHERE id = ?1').bind(f2.id, f1.email).run();
    await env.DB.prepare('DELETE FROM family_contacts WHERE family_id IN (?1, ?2)').bind(f1.id, f2.id).run(); // الاتنين إيميل بس، ونفس الإيميل بالظبط ← نفس الـ member_hash
    await payment(f1.id); await payment(f2.id);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(await n('SELECT COUNT(*) AS n FROM meta_audience_members WHERE removed_at IS NULL')).toBe(1); // member_hash واحد، مملوك لأول أسرة
    const fresh = (await req('GET', `/families/${f2.id}`, 'owner')).json.family;
    expect((await req('POST', `/families/${f2.id}/opt-out`, 'owner', { opt_out: true, expected_updated_at: fresh.updated_at })).status).toBe(200);
    await settle();
    expect(delCalls()).toHaveLength(1); // f2 مش مالكة السطر، بس الـ hash اتشال (الأشد أمانًا)
    expect(await removed('700000001')).toBe(1);
    await emit('family.optOutRequested', { familyId: f2.id }); // S2c: نفس الحدث تاني
    await settle();
    expect(delCalls()).toHaveLength(1);
  });

  it('S3: إعادة الموافقة بعد الإزالة ← نفس السطر بيرجع نشط والـ hashes بتترمم', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    const first = (await env.DB.prepare('SELECT first_sent_at FROM meta_audience_members').first<any>())!.first_sent_at;
    let fresh = (await req('GET', `/families/${a.id}`, 'owner')).json.family;
    await req('POST', `/families/${a.id}/opt-out`, 'owner', { opt_out: true, expected_updated_at: fresh.updated_at });
    await settle();
    expect(await removed('700000001')).toBe(1);
    fresh = (await req('GET', `/families/${a.id}`, 'owner')).json.family;
    await req('POST', `/families/${a.id}/opt-out`, 'owner', { opt_out: false, expected_updated_at: fresh.updated_at, evidence: 'fake evidence: guardian asked to resume (screenshot archived)' }); // رجّع الموافقة بدليل (بند التشديد ٢)
    calls.length = 0;
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(calls.filter((x) => x.url.includes('usersreplace'))).toHaveLength(1);
    expect(delCalls()).toHaveLength(0);
    const row = await env.DB.prepare('SELECT removed_at, em_hash, ph_hash, first_sent_at FROM meta_audience_members').first<any>();
    expect(row!.removed_at).toBeNull();
    expect(row!.em_hash).toBe(await sha256Hex(a.email)); // الـ hashes اترممت
    expect(row!.ph_hash).not.toBeNull();
    expect(row!.first_sent_at).toBe(first); // أول إرسال مبيتحركش
  });

  it('S3c: opt-out لأسرة مش في الجمهور ← مفيش job ولا مكالمة', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    const fresh = (await req('GET', `/families/${a.id}`, 'owner')).json.family;
    await req('POST', `/families/${a.id}/opt-out`, 'owner', { opt_out: true, expected_updated_at: fresh.updated_at });
    await settle();
    expect(delCalls()).toHaveLength(0);
    expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE type = 'meta.audienceRemove'")).toBe(0);
  });

  it('S4/S4d: دمج أسرتين في الجمهور ← سطور المصدر بتتشال بس، والدمج المتسلسل مبيسيبش سطر لأسرة مندمجة', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false }), b = await family({ ad: false }), c = await family({ ad: false });
    await payment(a.id); await payment(b.id); await payment(c.id);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(await n('SELECT COUNT(*) AS n FROM meta_audience_members WHERE removed_at IS NULL')).toBe(3);
    await emit('family.merged', { targetFamilyId: b.id, sourceFamilyId: a.id });
    await settle();
    const gone = delCalls().flatMap((x) => x.body.payload.data.map((r: string[]) => r[0]));
    expect(gone).toContain(await sha256Hex(a.email));
    expect(gone).not.toContain(await sha256Hex(b.email)); // hashes بتاعة b مبتتشالش
    expect(await n('SELECT COUNT(*) AS n FROM meta_audience_members WHERE removed_at IS NULL')).toBe(2);
    await emit('family.merged', { targetFamilyId: c.id, sourceFamilyId: b.id }); // دمج متسلسل
    await settle();
    const dangling = await env.DB.prepare(`SELECT COUNT(*) AS n FROM meta_audience_members m WHERE m.removed_at IS NULL AND m.family_id IN (SELECT id FROM families WHERE merged_into_id IS NOT NULL)`).first<{ n: number }>();
    expect(dangling!.n).toBe(0); // مفيش سطر نشط لأسرة مندمجة
    expect(await n('SELECT COUNT(*) AS n FROM meta_audience_members WHERE removed_at IS NULL')).toBe(1);
  });

  it('S5b/S5c: تخفي من غير جمهور ← مفيش job؛ تخفي من غير ربط ← الأعضاء بيفضلوا والمالك بيتنبه', async () => {
    await wipeFamilies();
    const a = await family({ ad: false });
    await emit('family.anonymized', { familyId: a.id });
    await settle();
    expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE type = 'meta.audienceRemove'")).toBe(0); // S5b
    const at = new Date(Date.now() - 86400000).toISOString();
    await env.DB.prepare(`INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at)
      VALUES ('700000001', ?1, 'paid', ?2, ?3, ?4, ?5, ?5, ?5, ?5)`).bind(hex64(888001), hex64(888002), hex64(888003), a.id, at).run();
    await emit('family.anonymized', { familyId: a.id });
    await settle();
    expect(delCalls()).toHaveLength(0); // مفيش ربط ← مفيش مكالمة
    expect(await removed('700000001')).toBe(0); // والعضو فضل نشط للمزامنة الأسبوعية
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert' AND dedupe_key LIKE 'meta_audience_remove_blocked:%'").first<{ n: number }>())!.n).toBe(1); // S5c: تنبيه
  });

  it('S6: opt-out بعد تغيير رقم الجمهور ← الإزالة بتتبعت للجمهور القديم اللي عليه السطر', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    await connect({ paid_audience_id: '700000002' }); // المالك غيّر الرقم
    const fresh = (await req('GET', `/families/${a.id}`, 'owner')).json.family;
    await req('POST', `/families/${a.id}/opt-out`, 'owner', { opt_out: true, expected_updated_at: fresh.updated_at });
    await settle();
    expect(delCalls()).toHaveLength(1);
    expect(delCalls()[0]!.url).toContain('/700000001/users'); // طلب الخصوصية ميتجاهلش
    expect(await removed('700000001')).toBe(1);
  });

  it('S6b/S6c: رقم جمهور مش أرقام ← فشل من غير fetch؛ ونفس الرقم لجمهورين ← خطأ إعداد', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await expect(env.DB.prepare("UPDATE meta_capi_credentials SET paid_audience_id = 'abc'").run()).rejects.toThrow(); // CHECK في قاعدة البيانات: أرقام بس
    const bad = await req('POST', '/meta/capi', 'owner', { access_token: 'fake-capi-token-123', dataset_id: '987654321', waba_id: '555000111', capi_enabled: true, paid_audience_id: 'abc' });
    expect(bad.status).not.toBe(200); // والـ route نفسه بيرفض
    expect(calls).toHaveLength(0); // مفيش أي fetch
    const c2 = await connect({ paid_audience_id: '700000009', current_audience_id: '700000009' });
    expect(c2.status).not.toBe(200); // الـ route بيرفض نفس الرقم لجمهورين
    await expect(env.DB.prepare("UPDATE meta_capi_credentials SET current_audience_id = paid_audience_id").run()).rejects.toThrow(); // و CHECK في القاعدة كمان — التصادم ممنوع من الكتابة أصلًا
    expect(calls).toHaveLength(0);
  });

  it('S7b: صفحة REPLACE بتفشل ٤٠٠ دائم ← المزامنة بتقف، صفحات النجاح محفوظة، ومفيش حذف', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await bulkEligible(450, 8500000, true); // ٤٥٠ أسرة بإيميلات ← ٣ صفحات REPLACE
    let nReplace = 0;
    const okReply = reply;
    reply = (url) => url.includes('usersreplace') && ++nReplace === 2 ? new Response('{"error":{"code":190}}', { status: 400 }) : okReply(url);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    reply = okReply;
    expect(nReplace).toBe(2); // مفيش صفحة تالتة بعد الفشل
    expect(await n('SELECT COUNT(*) AS n FROM meta_audience_members WHERE removed_at IS NULL')).toBe(200); // صفحة ١ بس اتسجلت
    const run = await env.DB.prepare("SELECT status FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run!.status).toBe('failed');
    expect(delCalls()).toHaveLength(0);
  });

  it('S7c: DELETE برقم استلام ناقص ← فشل الصفحة وإعادتها، ومفيش تمييز جزئي', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await syncedMembers('700000001', 300, 8600000); // ٢٠٠ معلّق من أصل ٥٠٠ ← أقل من النص فبيكمل
    await bulk('700000001', 200, { off: 100 });
    let partial = true;
    const okReply = reply;
    reply = (url) => url.endsWith('/users') && partial ? (partial = false, new Response('{"num_received":199}', { status: 200 })) : okReply(url);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    reply = okReply;
    expect(delCalls()).toHaveLength(2); // نفس الصفحة اتعادت
    expect(await removed('700000001')).toBe(200);
  });

  it.each([
    ['رد فاضي {}', '{}', 8610000],
    ['عدد كنص "200"', '{"num_received":"200"}', 8620000],
    ['عدد أعلى من الدفعة', '{"num_received":201}', 8630000],
  ])('S7d: تأكيد DELETE غامض (%s) ← فشل قابل لإعادة المحاولة والدليل محفوظ (مراجعة 29 H1 + Gemini M1)', async (_label, payload, off) => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await syncedMembers('700000001', 300, off);
    await bulk('700000001', 200, { off: 100 });
    const okReply = reply;
    reply = (url) => url.endsWith('/users') ? new Response(payload, { status: 200 }) : okReply(url);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    reply = okReply;
    expect(delCalls().length).toBeGreaterThanOrEqual(2); // اتعادت قبل الاستسلام
    expect(await removed('700000001')).toBe(0); // ولا سطر اتميّز متمسح
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = '700000001' AND removed_at IS NULL AND em_hash IS NOT NULL")).toBe(500); // الدليل محفوظ لإعادة المحاولة (٣٠٠ متزامن + ٢٠٠ معلّق)
    const run = await env.DB.prepare("SELECT status, error FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'failed', error: 'invalid_response' });
  });

  it.each([
    ['رد فاضي {}', '{}', 8640000],
    ['عدد كنص "200"', '{"num_received":"200"}', 8650000],
    ['عدد أعلى من الدفعة', '{"num_received":201}', 8660000],
  ])('S7e: تأكيد REPLACE غامض (%s) ← الصفحة مش ناجحة ومفيش تسجيل في السجل', async (_label, payload, off) => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await bulkEligible(200, off, true); // صفحة REPLACE واحدة من ٢٠٠ سطر
    const okReply = reply;
    reply = (url) => url.includes('usersreplace') ? new Response(payload, { status: 200 }) : okReply(url);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    reply = okReply;
    expect(calls.filter((c) => c.url.includes('usersreplace')).length).toBeGreaterThanOrEqual(2); // اتعادت
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members")).toBe(0); // مفيش دفعة اتسجلت ناجحة
    const run = await env.DB.prepare("SELECT status, error FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run!.status).toBe('failed');
  });

  it('S7f: جمهور مسموم ميحبسش إزالة الخصوصية من جمهور تاني — الفشل بيتأجل لآخر الجولة بالدليل (مراجعة جزء ١٥)', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001', current_audience_id: '700000002' });
    const a = await family({ ad: false });
    const em = await sha256Hex(a.email), mh = await sha256Hex(em + ':'), at = new Date().toISOString();
    for (const aud of ['700000001', '700000002']) { // 001 الأول بالقصد: هو المسموم
      await env.DB.prepare(`INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at)
        VALUES (?1, ?2, 'paid', ?3, NULL, ?4, ?5, ?5, ?5, ?5)`).bind(aud, mh, em, a.id, at).run();
    }
    reply = (url) => url.endsWith('/700000001/users') ? new Response('{"num_received":2}', { status: 200 }) : defaultReply()(url); // تأكيد زايد عن دفعة العضو الواحد = سم
    const fresh = (await req('GET', `/families/${a.id}`, 'owner')).json.family;
    await req('POST', `/families/${a.id}/opt-out`, 'owner', { opt_out: true, expected_updated_at: fresh.updated_at });
    await runOutbox(local, frt, new Date()); // الحدث بيتحول لـ job
    await runJobs(local, frt, new Date(), 20); // جولة واحدة بس
    expect(delCalls().filter((c) => c.url.includes('700000002'))).toHaveLength(1); // الجمهور السليم اتعالج في نفس الجولة
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = '700000002' AND removed_at IS NOT NULL")).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = '700000001' AND removed_at IS NOT NULL")).toBe(0); // المسموم لسه بدليله
    expect((await env.DB.prepare("SELECT payload_json FROM jobs WHERE type = 'meta.audienceRemove' AND status IN ('queued','running')").first<{ payload_json: string }>())!.payload_json).toContain('remove_attempt'); // إعادة مجدولة للمسموم بس
    reply = defaultReply();
    await settle(); // بعد ما السم بيروح: الإعادة بتكمل و001 بيتشال
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = '700000001' AND removed_at IS NOT NULL")).toBe(1);
  });

  it('S7g: وصول عدّاد إعادة الإزالة للحد (٣) ← فشل نهائي: remove_error + تنبيه مالك، والهاشات محفوظة (N2 جزء ١٨)', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    const em = await sha256Hex(a.email), mh = await sha256Hex(em + ':'), at = new Date().toISOString();
    await env.DB.prepare(`INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at)
      VALUES ('700000001', ?1, 'paid', ?2, NULL, ?3, ?4, ?4, ?4, ?4)`).bind(mh, em, a.id, at).run();
    reply = (url) => url.endsWith('/700000001/users') ? new Response('{"num_received":2}', { status: 200 }) : defaultReply()(url); // تأكيد غامض = قابل لإعادة المحاولة
    await env.DB.prepare(`INSERT INTO jobs (id, type, payload_json, cursor, status, attempts, created_at, updated_at) VALUES ('job_cap3', 'meta.audienceRemove', ?1, '', 'queued', 0, ?2, ?2)`)
      .bind(JSON.stringify({ member_hashes: [mh], remove_attempt: 3 }), at).run(); // العداد وصل الحد بالفعل
    await runJobs(local, frt, new Date(), 20);
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = '700000001' AND removed_at IS NOT NULL")).toBe(0); // العضو لسه نشط
    const row = await env.DB.prepare("SELECT remove_error, em_hash FROM meta_audience_members WHERE audience_id = '700000001'").first<{ remove_error: string | null; em_hash: string | null }>();
    expect(row!.remove_error).toBe('invalid_response');
    expect(row!.em_hash).toBe(em); // الدليل محفوظ للتدخل اليدوي
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert' AND dedupe_key LIKE 'meta_audience_remove_failed:%'")).toBe(1); // تنبيه مالك
    expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE type = 'meta.audienceRemove' AND status IN ('queued','running')")).toBe(0); // مفيش إعادة بعد الحد
  });

  it('مراجعة جزء ٢٦ N1: إزالة معلقة فاشلة دايمًا ← حد ٣ محاولات والسجل بيتقفل بتنبيه مالك واحد (dedupe على رقم الصف)', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const at = new Date().toISOString(), hex = (c: string) => c.repeat(64);
    await env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at) VALUES ('pend_cap', '700000001', ?1, ?2, NULL, 'suppression_race', ?3)")
      .bind(hex('c'), hex('d'), at).run();
    reply = (url) => url.endsWith('/700000001/users') ? new Response('{"num_received":2}', { status: 200 }) : defaultReply()(url); // تأكيد غامض = فشل قابل للإعادة
    for (const i of [1, 2, 3]) // ٣ جوبات إزالة مستقلة — كل واحد بيستنزف الصف المعلق وبيعد محاولة
      await env.DB.prepare(`INSERT INTO jobs (id, type, payload_json, cursor, status, attempts, created_at, updated_at) VALUES ('job_pend_cap_${i}', 'meta.audienceRemove', ?1, '', 'queued', 0, ?2, ?2)`)
        .bind(JSON.stringify({ member_hashes: [hex('c')], remove_attempt: 3 }), at).run(); // عداد الجوب على الحد — مفيش إعادة مجدولة
    await runJobs(local, frt, new Date(), 30);
    const row = await env.DB.prepare("SELECT attempts, completed_at, last_error, status, em_hash FROM meta_pending_removals WHERE id = 'pend_cap'").first<{ attempts: number; completed_at: string | null; last_error: string | null; status: string; em_hash: string | null }>();
    expect(row).toMatchObject({ attempts: 3, last_error: 'invalid_response', status: 'retry_exhausted' }); // ٣ محاولات وبس
    expect(row!.completed_at).toBeNull(); // استنفاد المحاولات ≠ إزالة مؤكدة: الصف مفتوح وهاشاته محفوظة، ومبيتستنزفش تاني من نفسه
    expect(row!.em_hash).toBe(hex('d'));
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert' AND dedupe_key = 'meta_pending_remove_gave_up:pend_cap'")).toBe(1); // تنبيه واحد على الصف
  });

  it('audit-26-45 H1: استنفاد المحاولات مبيقفلش الإزالة — retry_exhausted، وإعادة تفعيل المالك بتتأكد من ميتا فبس بعدها confirmed_removed', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const at = new Date().toISOString(), hex = (c: string) => c.repeat(64);
    await env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at) VALUES ('pend_ex', '700000001', ?1, ?2, NULL, 'suppression_race', ?3)")
      .bind(hex('e'), hex('f'), at).run();
    reply = (url) => url.endsWith('/700000001/users') ? new Response('{"num_received":2}', { status: 200 }) : defaultReply()(url);
    for (const i of [1, 2, 3])
      await env.DB.prepare(`INSERT INTO jobs (id, type, payload_json, cursor, status, attempts, created_at, updated_at) VALUES ('job_pend_ex_${i}', 'meta.audienceRemove', ?1, '', 'queued', 0, ?2, ?2)`)
        .bind(JSON.stringify({ member_hashes: [hex('e')], remove_attempt: 3 }), at).run();
    await runJobs(local, frt, new Date(), 30);
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE id = 'pend_ex' AND status = 'retry_exhausted' AND completed_at IS NULL AND em_hash IS NOT NULL")).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert' AND title LIKE '%POST /meta/capi/retry%' AND dedupe_key = 'meta_pending_remove_gave_up:pend_ex'")).toBe(1); // التنبيه فيه أمر الإعادة
    await runJobs(local, frt, new Date(Date.now() + 3_600_000), 30); // مفيش استنزاف تلقائي بعد الاستنفاد
    expect(await n("SELECT attempts AS n FROM meta_pending_removals WHERE id = 'pend_ex'")).toBe(3);
    reply = (url) => url.endsWith('/700000001/users') ? new Response('{"num_received":1}', { status: 200 }) : defaultReply()(url);
    expect((await req('POST', '/meta/capi/retry', 'owner', {})).status).toBe(202);
    await runJobs(local, frt, new Date(), 30);
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE id = 'pend_ex' AND status = 'confirmed_removed' AND completed_at IS NOT NULL AND em_hash IS NULL")).toBe(1);
  });

  it('audit-26-45 H1: استنفاد عدد كبير ← ملخص تنبيه واحد مش تنبيه لكل صف', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const at = new Date().toISOString(), hx = (i: number) => i.toString(16).padStart(64, '0');
    for (let i = 1; i <= 6; i++)
      await env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at, attempts) VALUES (?4, '700000001', ?1, ?2, NULL, 'suppression_race', ?3, 2)")
        .bind(hx(i), hx(i + 100), at, 'pend_m' + i).run();
    reply = (url) => url.endsWith('/700000001/users') ? new Response('{"num_received":0}', { status: 200 }) : defaultReply()(url);
    await env.DB.prepare("INSERT INTO jobs (id, type, payload_json, cursor, status, attempts, created_at, updated_at) VALUES ('job_pend_mass', 'meta.audienceRemove', ?1, '', 'queued', 0, ?2, ?2)").bind(JSON.stringify({ drain_pending: true, remove_attempt: 3 }), at).run();
    await runJobs(local, frt, new Date(), 30);
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE status = 'retry_exhausted'")).toBe(6);
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert' AND dedupe_key LIKE 'meta_pending_remove_gave_up_batch:%'")).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert' AND dedupe_key LIKE 'meta_pending_remove_gave_up:%'")).toBe(0);
  });

  it('تدقيق ٣١ High LIKELY: كبت إعلاني اتسجل أثناء رفع الدفعة ← العضو ميتسجلش نشط وإزالة تعويضية بتتجدول بالدليل', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    const ids = await suppressionIdentities({ email: a.email, phones: [a.phone] });
    const at = new Date().toISOString();
    const okReply = reply;
    reply = async (url) => { // الكبت بييجي في نافذة الشبكة: بعد فحص ما قبل الإرسال وقبل قيود السجل
      if (url.includes('usersreplace')) {
        for (const [i, idn] of ids.entries()) await env.DB.prepare("INSERT INTO opt_out_suppression (id, channel, identity_kind, identity_hash, family_id, reason, created_at, created_by) VALUES (?1, 'ads', ?2, ?3, NULL, 'opt_out', ?4, 'user:u_owner')")
          .bind('supp_race_' + i, idn.kind, idn.hash, at).run();
        return new Response('{"num_received":1}', { status: 200 });
      }
      return okReply(url);
    };
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await runJobs(local, frt, new Date(), 20);
    reply = okReply;
    expect(calls.filter((c) => c.url.includes('usersreplace'))).toHaveLength(1); // الدفعة اترفعت فعلًا (الكبت جه متأخر)
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE family_id = ?1 AND removed_at IS NULL", a.id)).toBe(0); // ميتسجلش نشط — ممنوع مسح removed_at لمكبوت
    const job = await env.DB.prepare("SELECT payload_json FROM jobs WHERE type = 'meta.audienceRemove' ORDER BY created_at DESC LIMIT 1").first<{ payload_json: string }>();
    expect(job).not.toBeNull(); // إزالة تعويضية اتجدولت (ممكن تكون خلصت في نفس الجولة)
    expect(job!.payload_json).toContain('member_hashes');
    await settle(); // الإزالة التعويضية بتكمل من غير ما تبوظ حاجة
    // تدقيق ٣٢ H1: أول رفع للأسرة = مفيش صف سجل يتسترجع منه — الإزالة لازم توصل ميتا من سجل الإزالة المعلق الدائم
    expect(calls.filter((c) => c.url.endsWith('/users')).length).toBeGreaterThanOrEqual(1);
    expect(await n('SELECT COUNT(*) AS n FROM meta_pending_removals WHERE completed_at IS NULL')).toBe(0); // اتستنزف بعد تأكيد ميتا
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE completed_at IS NOT NULL AND reason = 'suppression_race' AND em_hash IS NULL AND ph_hash IS NULL")).toBeGreaterThanOrEqual(1); // تدقيق ٣٣: السجل اتعمل فعلًا واتقفل (مش مجرد صفر) وهاشاته اتمسحت عند الاكتمال
  });

  it('تدقيق ٣٢ H2: قيد السجل بيفحص الكبت جوه نفس القيد — كبت كاسب السباق بيحافظ على الـ tombstone وبيسجّل إزالة معلقة بدليل الرفع', async () => {
    const at = new Date().toISOString(), hex = (c: string) => c.repeat(64);
    await env.DB.prepare("INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at, removed_at) VALUES ('aud1', ?1, 'paid', ?2, NULL, 'fam1', ?3, ?3, ?3, ?3, ?3)")
      .bind(hex('a'), hex('b'), at).run(); // عضو متُومبستون
    await env.DB.prepare("INSERT INTO opt_out_suppression (id, channel, identity_kind, identity_hash, family_id, reason, created_at, created_by) VALUES ('supp_h2', 'ads', 'email', ?1, NULL, 'opt_out', ?2, 'user:u_owner')")
      .bind(hex('b'), at).run(); // كبت نشط على نفس الهوية
    await env.DB.prepare(LEDGER_UPSERT_SQL).bind('aud1', hex('a'), 'paid', hex('b'), null, 'fam1', at, JSON.stringify([hex('b')])).run();
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = 'aud1' AND member_hash = ?1", hex('a'))).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = 'aud1' AND member_hash = ?1 AND removed_at IS NULL", hex('a'))).toBe(0); // ميتمسحش removed_at لمكبوت
    await env.DB.prepare(PENDING_IF_SUPPRESSED_SQL).bind('aud1', hex('a'), 'paid', hex('b'), null, 'fam1', at, JSON.stringify([hex('b')]), 'pend_h2').run();
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE id = 'pend_h2' AND completed_at IS NULL AND audience_id = 'aud1' AND em_hash = ?1", hex('b'))).toBe(1); // الدليل اتسجل
    await env.DB.prepare(LEDGER_UPSERT_SQL).bind('aud1', hex('a'), 'paid', hex('b'), null, 'fam1', at, '[]').run(); // من غير كبت: تنشيط عادي
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = 'aud1' AND member_hash = ?1 AND removed_at IS NULL", hex('a'))).toBe(1);
  });

  it('تدقيق ٣٣ H2: الإدراج الأول لعضو جديد مكبوت بيتسجل tombstone (مش نشط) وبدون هاشات في الدفتر، والسجل المعلق بيحمل الدليل', async () => {
    const at = new Date().toISOString(), hex = (c: string) => c.repeat(64);
    await env.DB.prepare("INSERT INTO opt_out_suppression (id, channel, identity_kind, identity_hash, family_id, reason, created_at, created_by) VALUES ('supp_h2b', 'ads', 'email', ?1, NULL, 'opt_out', ?2, 'user:u_owner')").bind(hex('d'), at).run();
    await env.DB.prepare(LEDGER_UPSERT_SQL).bind('aud2', hex('c'), 'paid', hex('d'), null, 'fam2', at, JSON.stringify([hex('d')])).run();
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = 'aud2' AND member_hash = ?1 AND removed_at IS NOT NULL AND em_hash IS NULL AND ph_hash IS NULL", hex('c'))).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = 'aud2' AND removed_at IS NULL")).toBe(0);
    await env.DB.prepare(PENDING_IF_SUPPRESSED_SQL).bind('aud2', hex('c'), 'paid', hex('d'), null, 'fam2', at, JSON.stringify([hex('d')]), 'pend_h2b').run();
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE id = 'pend_h2b' AND em_hash = ?1", hex('d'))).toBe(1);
    await env.DB.prepare("UPDATE opt_out_suppression SET lifted_at = ?1 WHERE id = 'supp_h2b'").bind(at).run(); // رفع الكبت: إدراج أول عادي بيبقى نشط
    await env.DB.prepare(LEDGER_UPSERT_SQL).bind('aud2', hex('e'), 'paid', hex('f'), null, 'fam3', at, JSON.stringify([hex('d')])).run();
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = 'aud2' AND member_hash = ?1 AND removed_at IS NULL AND em_hash = ?2", hex('e'), hex('f'))).toBe(1);
  });

  it('تدقيق ٣٣ (a): سجل معلق + صف دفتر نشط لنفس العضو ← عملية إزالة واحدة وبتقفل الاتنين (والهاشات بتتمسح)', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const at = new Date().toISOString(), hex = (c: string) => c.repeat(64);
    await env.DB.prepare(`INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at)
      VALUES ('700000001', ?1, 'paid', ?2, NULL, 'fam_a', ?3, ?3, ?3, ?3)`).bind(hex('1'), hex('2'), at).run();
    await env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at) VALUES ('pend_a', '700000001', ?1, ?2, NULL, 'upload_race_lost', ?3)").bind(hex('1'), hex('2'), at).run();
    await env.DB.prepare(`INSERT INTO jobs (id, type, payload_json, cursor, status, attempts, created_at, updated_at) VALUES ('job_a', 'meta.audienceRemove', ?1, '', 'queued', 0, ?2, ?2)`).bind(JSON.stringify({ member_hashes: [hex('1')] }), at).run();
    const before = calls.filter((c) => c.url.endsWith('/users')).length;
    await runJobs(local, frt, new Date(), 20);
    expect(calls.filter((c) => c.url.endsWith('/users')).length - before).toBe(1); // طلب واحد
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE id = 'pend_a' AND completed_at IS NOT NULL AND em_hash IS NULL")).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = '700000001' AND removed_at IS NOT NULL")).toBe(1);
  });

  it('تدقيق خارجي ٦: صف نشط بهاشات فاضية + سجل معلق بالدليل ← الإزالة بتستخدم هاشات السجل المعلق، ومفيش طلب فاضي بيتبعت', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const at = new Date().toISOString(), hex = (c: string) => c.repeat(64);
    await env.DB.prepare(`INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at)
      VALUES ('700000001', ?1, 'paid', NULL, NULL, 'fam_x', ?2, ?2, ?2, ?2)`).bind(hex('7'), at).run();
    await env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at) VALUES ('pend_x', '700000001', ?1, ?2, NULL, 'upload_race_lost', ?3)").bind(hex('7'), hex('8'), at).run();
    await env.DB.prepare(`INSERT INTO jobs (id, type, payload_json, cursor, status, attempts, created_at, updated_at) VALUES ('job_x', 'meta.audienceRemove', ?1, '', 'queued', 0, ?2, ?2)`).bind(JSON.stringify({ member_hashes: [hex('7')] }), at).run();
    const before = calls.length;
    await runJobs(local, frt, new Date(), 20);
    const sent = calls.slice(before).filter((c) => c.url.endsWith('/users'));
    expect(sent.length).toBe(1);
    expect(sent[0]!.body.payload.data).toEqual([[hex('8'), '']]);
  });

  it('تدقيق ٣٣ (c): عملية معلقة مفتوحة واحدة لكل (جمهور، عضو)، والمحاولة المعاد جدولتها بتتعدّ', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const at = new Date().toISOString(), hex = (c: string) => c.repeat(64);
    await env.DB.prepare("INSERT INTO opt_out_suppression (id, channel, identity_kind, identity_hash, family_id, reason, created_at, created_by) VALUES ('supp_c', 'ads', 'email', ?1, NULL, 'opt_out', ?2, 'user:u_owner')").bind(hex('4'), at).run();
    for (const id of ['pend_c1', 'pend_c2']) await env.DB.prepare(PENDING_IF_SUPPRESSED_SQL).bind('700000001', hex('3'), 'paid', hex('4'), null, 'fam_c', at, JSON.stringify([hex('4')]), id).run();
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE audience_id = '700000001' AND member_hash = ?1 AND completed_at IS NULL", hex('3'))).toBe(1); // التكرار اتجاهل
    reply = (url) => url.endsWith('/700000001/users') ? new Response('{"num_received":2}', { status: 200 }) : defaultReply()(url); // فشل قابل للإعادة
    await env.DB.prepare(`INSERT INTO jobs (id, type, payload_json, cursor, status, attempts, created_at, updated_at) VALUES ('job_c', 'meta.audienceRemove', ?1, '', 'queued', 0, ?2, ?2)`).bind(JSON.stringify({ member_hashes: [hex('3')], remove_attempt: 0 }), at).run();
    await runJobs(local, frt, new Date(), 1);
    const row = await env.DB.prepare("SELECT attempts FROM meta_pending_removals WHERE id = 'pend_c1'").first<{ attempts: number }>();
    expect(row!.attempts).toBe(1); // المحاولة المعاد جدولتها اتعدّت (كانت بتتخطى)
  });

  it('تدقيق ٣٣ (c): ترحيل 0123 على بيانات فيها مكررات (من جزء ٢٦) — بيقفل المكررات ويحتفظ بالأقدم وبيبني الفهرس من غير فشل', async () => {
    await env.DB.prepare('DROP INDEX idx_meta_pending_removals_open_unique').run();
    const ins = (id: string, mh: string, at: string) => env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at) VALUES (?1, '700000009', ?2, ?2, NULL, 'upload_race_lost', ?3)").bind(id, mh, at);
    const h1 = '7'.repeat(64), h2 = '8'.repeat(64);
    await env.DB.batch([ins('dup_b', h1, '2026-12-01T10:00:00.000Z'), ins('dup_a', h1, '2026-12-01T09:00:00.000Z'), ins('dup_c', h1, '2026-12-01T11:00:00.000Z'), ins('solo', h2, '2026-12-01T09:30:00.000Z')]);
    for (const stmt of migration0123.split(/;\s*\n/).map((x) => x.replace(/^--.*$/gm, '').trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
    const open = (await env.DB.prepare("SELECT id FROM meta_pending_removals WHERE audience_id = '700000009' AND completed_at IS NULL ORDER BY id").all<{ id: string }>()).results.map((r) => r.id);
    expect(open).toEqual(['dup_a', 'solo']); // الأقدم لكل عضو
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE audience_id = '700000009' AND last_error = 'deduped_by_0123' AND em_hash IS NULL")).toBe(2);
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE audience_id = '700000009'")).toBe(4); // مفيش حاجة اتمسحت
    await expect(ins('dup_d', h1, '2026-12-01T12:00:00.000Z').run()).rejects.toThrow(/UNIQUE/i); // الفهرس شغال
  });

  it('تدقيق ٣٣ F6: ترحيل 0124 مبيفتحش صف استنفاد قديم لو فيه صف مفتوح لنفس (جمهور، عضو) — بدل ما يكسر الفهرس الفريد', async () => {
    const hx = '9'.repeat(64), hy = 'a'.repeat(64);
    const ins = (id: string, mh: string, at: string, done: string | null, att: number, err: string | null) => env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at, completed_at, attempts, last_error, status) VALUES (?1, '700000010', ?2, ?2, NULL, 'upload_race_lost', ?3, ?4, ?5, ?6, 'pending')").bind(id, mh, at, done, att, err);
    await env.DB.batch([ins('f6_old_exh', hx, '2026-11-01T09:00:00.000Z', '2026-11-01T09:05:00.000Z', 3, 'invalid_response'), ins('f6_open', hx, '2026-11-02T09:00:00.000Z', null, 0, null), ins('f6_solo_exh', hy, '2026-11-01T09:00:00.000Z', '2026-11-01T09:05:00.000Z', 3, 'invalid_response')]);
    const stmts = migration0124.split(/;\s*\n/).map((x) => x.replace(/^--.*$/gm, '').trim()).filter((x) => /^UPDATE/i.test(x));
    for (const stmt of stmts) await env.DB.prepare(stmt).run(); // لازم مايرميش UNIQUE
    const st = async (id: string) => (await env.DB.prepare('SELECT status, completed_at, em_hash FROM meta_pending_removals WHERE id = ?1').bind(id).first<{ status: string; completed_at: string | null; em_hash: string | null }>())!;
    expect(await st('f6_solo_exh')).toMatchObject({ status: 'retry_exhausted', completed_at: null }); // اتفتح من جديد
    expect(await st('f6_old_exh')).toMatchObject({ status: 'retry_exhausted' }); // متفتحش: فيه صف مفتوح لنفس العضو
    expect((await st('f6_old_exh')).completed_at).not.toBeNull();
    expect((await st('f6_old_exh')).em_hash).toBe(hx); // الدليل محفوظ
  });

  it('تدقيق ٣٤ N2: التزام إزالة جديد لعضو صفه استنفد محاولاته بيعيد التفعيل (pending) ويحتفظ بالدليل، مش بيتجاهل', async () => {
    const mh = 'b'.repeat(64), idh = 'c'.repeat(64), em = 'd'.repeat(64);
    await env.DB.prepare("INSERT INTO opt_out_suppression (id, channel, identity_kind, identity_hash, family_id, reason, created_at, created_by) VALUES (?1, 'ads', 'email', ?2, NULL, 'opt_out', ?3, 'test')").bind(ulid(), idh, new Date().toISOString()).run();
    await env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at, attempts, status, last_error) VALUES ('n2_exh', '700000009', ?1, ?2, NULL, 'suppression_race', '2026-11-01T09:00:00.000Z', 3, 'retry_exhausted', 'invalid_response')").bind(mh, em).run();
    await env.DB.prepare(PENDING_IF_SUPPRESSED_SQL).bind('700000009', mh, 'paid', em, null, 'fam', new Date().toISOString(), JSON.stringify([idh]), ulid()).run();
    const row = await env.DB.prepare("SELECT status, attempts, last_error, em_hash, completed_at FROM meta_pending_removals WHERE id = 'n2_exh'").first<Record<string, unknown>>();
    expect(row).toMatchObject({ status: 'pending', attempts: 0, em_hash: em, completed_at: null });
    expect(await n("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE audience_id = '700000009'")).toBe(1);
    await env.DB.prepare('DELETE FROM opt_out_suppression').run();
  });

  it('تدقيق ٣٤ N6: ترحيل 0126 بيوصّل قاعدة طبّقت 0124 القديمة لنفس الحالة، ومتكرر بأمان، ومبيفتحش صف ولا بيمسح هاشات', async () => {
    const hx = 'e'.repeat(64);
    const ins = (id: string, mh: string, done: string | null, st: string, em: string | null) => env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at, completed_at, status) VALUES (?1, '700000008', ?2, ?3, NULL, 'suppression_race', '2026-11-01T09:00:00.000Z', ?4, ?5)").bind(id, mh, em, done, st);
    await env.DB.batch([ins('n6_closed_pending', 'f1'.repeat(32), '2026-11-01T09:05:00.000Z', 'pending', null), ins('n6_open_confirmed', 'f2'.repeat(32), null, 'confirmed_removed', hx), ins('n6_closed_exh', 'f3'.repeat(32), '2026-11-01T09:05:00.000Z', 'retry_exhausted', hx)]);
    const snap = async () => (await env.DB.prepare("SELECT id, status, completed_at, em_hash FROM meta_pending_removals WHERE id LIKE 'n6_%' ORDER BY id").all()).results;
    const stmts = migration0126.split(/;\s*\n/).map((x) => x.replace(/^--.*$/gm, '').trim()).filter((x) => /^UPDATE/i.test(x));
    expect(stmts).toHaveLength(2);
    for (const st of stmts) await env.DB.prepare(st).run();
    const once = await snap();
    expect(once).toEqual([
      { id: 'n6_closed_exh', status: 'retry_exhausted', completed_at: '2026-11-01T09:05:00.000Z', em_hash: hx },
      { id: 'n6_closed_pending', status: 'confirmed_removed', completed_at: '2026-11-01T09:05:00.000Z', em_hash: null },
      { id: 'n6_open_confirmed', status: 'pending', completed_at: null, em_hash: hx },
    ]);
    for (const st of stmts) await env.DB.prepare(st).run();
    expect(await snap()).toEqual(once);
  });

  it('تدقيق ٣٣ (b): أكتر من ٥٠٠ إزالة معلقة ← استنزاف بترتيب ثابت وتكملة بجوب تاني لحد ما الكل يتقفل', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const at = new Date().toISOString();
    const hx = (i: number) => i.toString(16).padStart(64, '0');
    const stmts = [];
    for (let i = 0; i < 503; i++) stmts.push(env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at) VALUES (?1, '700000001', ?2, ?2, NULL, 'suppression_race', ?3)").bind('pend_b' + String(i).padStart(4, '0'), hx(i + 1), at));
    await env.DB.batch(stmts);
    await env.DB.prepare(`INSERT INTO jobs (id, type, payload_json, cursor, status, attempts, created_at, updated_at) VALUES ('job_b', 'meta.audienceRemove', ?1, '', 'queued', 0, ?2, ?2)`).bind(JSON.stringify({ drain_pending: true }), at).run();
    await settle();
    expect(await n('SELECT COUNT(*) AS n FROM meta_pending_removals WHERE completed_at IS NULL')).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM meta_pending_removals WHERE completed_at IS NOT NULL AND em_hash IS NULL')).toBe(503);
  });

  it('تدقيق ٣٣ H1: سجل معلق مفتوح من غير جوب إزالة ← المطابقة الدورية بتجدول استنزاف، والمزامنة بتصحّي الجوب بعد الدفعة', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const at = new Date().toISOString(), hex = (c: string) => c.repeat(64);
    await env.DB.prepare("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at) VALUES ('pend_h1', '700000001', ?1, ?2, NULL, 'upload_race_lost', ?3)").bind(hex('5'), hex('6'), at).run();
    expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE type = 'meta.audienceRemove'")).toBe(0);
    await runEvery5m(local, frt, new Date());
    expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE type = 'meta.audienceRemove' AND payload_json LIKE '%drain_pending%'")).toBe(1);
    await runEvery5m(local, frt, new Date()); // جوب شغال بالفعل ← مفيش تكرار
    expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE type = 'meta.audienceRemove' AND payload_json LIKE '%drain_pending%'")).toBe(1);
    await settle();
    expect(await n('SELECT COUNT(*) AS n FROM meta_pending_removals WHERE completed_at IS NULL')).toBe(0);
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await runJobs(local, frt, new Date(), 20);
    expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE type = 'meta.audienceRemove' AND payload_json LIKE '%drain_pending%'")).toBeGreaterThanOrEqual(1); // الجوب اتجدول بعد دفعة بدفتر
  });

  it('S8e: مزامنتين في نفس الوقت لنفس الجمهور ← التانية 409', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    await bulkEligible(600, 8700000); // صفحتين على الأقل ← المزامنة الأولى لسه شغالة بعد الطلب
    const p1 = await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {});
    const p2 = await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {});
    expect(p1.status).toBe(202);
    expect(p2.status).toBe(409);
    await settle();
    expect(await n("SELECT COUNT(*) AS n FROM meta_audience_runs WHERE status = 'running'")).toBe(0);
  });

  it('S10a: بيئة staging ← صفر fetch للمزامنة والإزالة، والسجل مبيتلمسش', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    await env.DB.prepare('DELETE FROM jobs').run(); // نشيل job اختبار الربط ونزرع job المزامنة إيدينا عشان ميعملوش flush محلي
    const runId = ulid(), jobId = ulid(), at0 = new Date().toISOString();
    await env.DB.prepare(`INSERT INTO jobs (id, type, payload_json, status, progress, attempts, created_at, updated_at) VALUES (?1, 'meta.audienceSync', ?2, 'queued', 0, 0, ?3, ?3)`).bind(jobId, JSON.stringify({ run_id: runId }), at0).run();
    await env.DB.prepare(`INSERT INTO meta_audience_runs (id, audience_key, audience_id, job_id, session_id, status, started_at, created_at, updated_at) VALUES (?1, 'paid', '700000001', ?2, 42, 'running', ?3, ?3, ?3)`).bind(runId, jobId, at0).run();
    const stg = { ...env, APP_ENV: 'staging', INTEGRATION_ENC_KEY: key } as unknown as Env;
    await runJobs(stg, frt, new Date(), 20);
    expect(calls).toHaveLength(0);
    const run = await env.DB.prepare("SELECT status, error FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'failed', error: 'not_configured' });
    expect(await n('SELECT COUNT(*) AS n FROM meta_audience_members')).toBe(0);
  });

  it('S10b: قفل الربط مبيمنعش إزالة الخصوصية', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    await connect({ capi_enabled: false }); // kill switch
    const fresh = (await req('GET', `/families/${a.id}`, 'owner')).json.family;
    await req('POST', `/families/${a.id}/opt-out`, 'owner', { opt_out: true, expected_updated_at: fresh.updated_at });
    await settle();
    expect(delCalls()).toHaveLength(1); // إزالة الخصوصية بتكمل حتى والربط مقفول
    expect(await removed('700000001')).toBe(1);
  });

  it('S10c: سجل التدقيق فيه member_hash بس — مفيش em/ph ولا قيم خام', async () => {
    await wipeFamilies();
    await connect({ paid_audience_id: '700000001' });
    const a = await family({ ad: false });
    await payment(a.id);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    const emH = await sha256Hex(a.email), phH = await sha256Hex(a.phone.slice(1));
    const leak = await env.DB.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'meta_audience_members' AND (instr(COALESCE(before_json,''), ?1) > 0 OR instr(COALESCE(after_json,''), ?1) > 0 OR instr(COALESCE(before_json,''), ?2) > 0 OR instr(COALESCE(after_json,''), ?2) > 0)`)
      .bind(emH, phH).first<{ n: number }>();
    expect(leak!.n).toBe(0);
  });
});

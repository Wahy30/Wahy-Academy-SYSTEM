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
import { buildCapiEvent } from '../src/integrations/meta-capi';
import { createCard, frt, n, req as baseReq, resetFamilies } from './support/families-harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';

const key = b64url(new Uint8Array(32).fill(51));
const local: Env = { ...env, APP_ENV: 'local', INTEGRATION_ENC_KEY: key };
const req = (method: string, path: string, role: Role | null, body?: unknown) => baseReq(method, path, role, body, local);
const calls: { url: string; auth: string | null; body: any }[] = [];
let reply: (url: string) => Response = (url) => new Response(JSON.stringify(url.includes('/events') ? { events_received: 1, fbtrace_id: 'trace-fake' } : url.includes('usersreplace') ? { num_received: 1 } : { id: '987654321' }), { status: 200 });
let phoneSeq = 400;

const settle = async (now = new Date()) => { for (let i = 0; i < 4; i++) { await runOutbox(local, frt, now); await runJobs(local, frt, now, 20); } };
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
  await env.DB.batch(['meta_events', 'meta_audience_runs', 'meta_capi_credentials', 'jobs', 'event_handlers_done', 'events'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  await env.DB.prepare("DELETE FROM tasks WHERE type_key = 'system_alert'").run();
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network forbidden'));
  setMetaCapiFetcher(async (url, init) => { calls.push({ url, auth: new Headers(init.headers).get('authorization'), body: init.body ? JSON.parse(String(init.body)) : null }); return reply(url); });
});
afterEach(() => {
  setMetaCapiFetcher(undefined);
  reply = (url) => new Response(JSON.stringify(url.includes('/events') ? { events_received: 1, fbtrace_id: 'trace-fake' } : url.includes('usersreplace') ? { num_received: 1 } : { id: '987654321' }), { status: 200 });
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
});

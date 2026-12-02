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
  await env.DB.batch(['meta_events', 'meta_audience_runs', 'meta_capi_credentials', 'meta_audience_members', 'jobs', 'event_handlers_done', 'events'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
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

describe('إزالة أعضاء الجمهور (خصوصية)', () => {
  const hex64 = (seed: number) => seed.toString(16).padStart(64, '0');
  const member = async (audId: string, seed: number, over: Record<string, unknown> = {}) => {
    const at = new Date(Date.now() - 86400000).toISOString();
    await env.DB.prepare(`INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at)
      VALUES (?1, ?2, 'paid', ?3, ?4, ?5, ?6, ?6, ?6, ?6)`).bind(audId, hex64(seed), hex64(seed + 1000), hex64(seed + 2000), 'fam_' + seed, at).run();
  };
  const removed = (audId: string) => n('SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = ?1 AND removed_at IS NOT NULL', audId);
  const delCalls = () => calls.filter((x) => x.url.endsWith('/users'));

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
    expect(run).toMatchObject({ status: 'done', removed_count: 3 });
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
    const run = await env.DB.prepare("SELECT status, removed_count FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'done', removed_count: 2 });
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

  it('أكتر من صفحة إزالة: ٤٥٠ عضو ← ٣ مكالمات بالترتيب من غير تكرار', async () => {
    await connect({ paid_audience_id: '700000001' });
    for (let i = 1; i <= 450; i++) await member('700000001', i);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    const d = delCalls();
    expect(d.map((x) => x.body.payload.data.length)).toEqual([200, 200, 50]);
    const all = d.flatMap((x) => x.body.payload.data.map((r: string[]) => r[0]));
    expect(new Set(all).size).toBe(450);
    expect(await removed('700000001')).toBe(450);
  });

  it('وقف الأمان: إزالة كتلة ضخمة من السجل ← review_required من غير أي مكالمة حذف', async () => {
    await connect({ paid_audience_id: '700000001' });
    for (let i = 1; i <= 600; i++) await member('700000001', i);
    expect((await req('POST', '/meta/capi/audiences/paid/sync', 'owner', {})).status).toBe(202);
    await settle();
    expect(delCalls()).toHaveLength(0);
    expect(await removed('700000001')).toBe(0);
    const run = await env.DB.prepare("SELECT status, error FROM meta_audience_runs ORDER BY started_at DESC LIMIT 1").first<any>();
    expect(run).toMatchObject({ status: 'failed', error: 'review_required' });
  });

  it('إعادة نفس المزامنة من غير تغيير ← مفيش مكالمات حذف', async () => {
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
  });
});

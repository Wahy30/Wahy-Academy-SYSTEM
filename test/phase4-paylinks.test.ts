// معيار تمام المرحلة ٤ (لينكات الدفع): الربط من الإعدادات (قاعدة v2.3)، كل اتصال بـ PayPal في job بعد الطلب،
// والدفع المؤكد عند PayPal = «طلب دفعة» مستني تأكيد الإدارة (Q32 الخيار A) من غير تكرار لو الحدث اتعاد.
// كل البيانات وهمية (أرقام 555). مفيش شبكة: PayPal بيتحقن وهمي، و fetch الحقيقي ممنوع.
import { env } from 'cloudflare:test';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runOutbox } from '../src/worker/outbox';
import { runJobs } from '../src/worker/jobs';
import { runEvery5m } from '../src/worker/cron';
import { b64url } from '../src/shared/crypto';
import { ulid } from '../src/shared/ulid';
import { setPayPalFetcher } from '../src/modules/paylinks/service';
import { GATEWAY_REQUEST_ACTOR } from '../src/modules/billing/gateway-requests';
import { parseMoney, formatMoney, trustedPayerUrl } from '../src/integrations/paypal';
import { createCard, frt, n, req as baseReq, resetFamilies } from './support/families-harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';

const key = b64url(new Uint8Array(32).fill(61));
const local: Env = { ...env, APP_ENV: 'local', INTEGRATION_ENC_KEY: key };
const req = (method: string, path: string, role: Role | null, body?: unknown) => baseReq(method, path, role, body, local);
const calls: { method: string; url: string }[] = [];
let invoiceState: () => Record<string, unknown> = () => ({ status: 'SENT' });
let seq = 700;

function paypal(url: string, init: RequestInit): Response {
  const method = init.method ?? 'GET';
  calls.push({ method, url });
  const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  if (url.endsWith('/v1/oauth2/token')) return j({ access_token: 'fake-access', expires_in: 3600 });
  if (method === 'POST' && url.endsWith('/v2/invoicing/invoices')) return j({ id: 'INV2-FAKE-0001' }, 201);
  if (url.endsWith('/send')) return j({ href: 'https://www.sandbox.paypal.com/invoice/p/#INV2-FAKE-0001' });
  if (url.endsWith('/cancel')) return new Response(null, { status: 204 });
  if (method === 'GET' && url.endsWith('/INV2-FAKE-0001')) return j(invoiceState());
  return j({ name: 'RESOURCE_NOT_FOUND' }, 404);
}
const paid = (value = '120.00', txn = 'PAYID-FAKE-1') => () => ({ status: 'PAID', payments: { paid_amount: { currency_code: 'USD', value }, transactions: [{ payment_id: txn }] } });
const later = (min: number) => new Date(Date.now() + min * 60_000);
const settle = async (now = new Date()) => { for (let i = 0; i < 4; i++) { await runOutbox(local, frt, now); await runJobs(local, frt, now, 20); } };
const poll = async (now: Date) => { await runEvery5m(local, frt, now); await settle(now); };

async function familyWithInvoice(amount = 12000, currency = 'USD') {
  const c = await createCard('+1212555' + String(++seq).padStart(4, '0'), { email: `pay${seq}@example.test` });
  const id = ulid(), at = new Date().toISOString();
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-12-01','2027-01-01','2026-12-05',?3,?4,0,?4,'open',?5,?5)")
    .bind(id, c.family.id, currency, amount, at).run();
  return { familyId: c.family.id, invoiceId: id };
}
const connect = (over: Record<string, unknown> = {}) => req('POST', '/paylinks/connection', 'owner', { client_id: 'FAKE_client_id_1234567890', secret: 'FAKE_secret_value_1234567890', mode: 'sandbox', enabled: true, ...over });

beforeAll(resetFamilies);
beforeEach(async () => {
  calls.length = 0;
  invoiceState = () => ({ status: 'SENT' });
  await env.DB.batch(['payment_links', 'paypal_credentials', 'jobs', 'event_handlers_done', 'events'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  await env.DB.prepare("DELETE FROM tasks WHERE type_key = 'system_alert'").run();
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network forbidden'));
  setPayPalFetcher(async (u, i) => paypal(u, i));
});
afterEach(() => {
  setPayPalFetcher(undefined);
  try { expect(globalThis.fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); }
});

describe('ربط PayPal من الإعدادات', () => {
  it('المالك بس، والقيم السرية مبترجعش، والاختبار job بعد الطلب', async () => {
    expect((await req('GET', '/paylinks/connection', 'admin')).status).toBe(403);
    expect((await connect()).status).toBe(200);
    const r = await req('GET', '/paylinks/connection', 'owner');
    expect(r.json).toMatchObject({ configured: true, mode: 'sandbox', enabled: true });
    expect(JSON.stringify(r.json)).not.toContain('FAKE_secret');
    const stored = await env.DB.prepare('SELECT client_id_ciphertext, secret_ciphertext FROM paypal_credentials').first<Record<string, string>>();
    expect(stored!.secret_ciphertext.startsWith('v1.')).toBe(true);
    expect(JSON.stringify(stored)).not.toContain('FAKE_');
    expect(calls).toHaveLength(0); // مفيش اتصال جوه الطلب
    expect((await req('POST', '/paylinks/connection/test', 'owner')).status).toBe(202);
    await settle();
    expect((await req('GET', '/paylinks/connection', 'owner')).json.test_status).toBe('connected');
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'paypal_credentials' AND after_json LIKE '%FAKE_%'")).toBe(0);
  });
});

describe('لينك دفع لفاتورة ← طلب دفعة مستني المراجعة', () => {
  it('الإنشاء job بعد الطلب، والدفع المؤكد بيعمل طلب دفعة pending مرة واحدة بس', async () => {
    await connect();
    const { familyId, invoiceId } = await familyWithInvoice();
    const created = await req('POST', '/paylinks', 'admin', { invoice_id: invoiceId });
    expect(created.status).toBe(202);
    expect(created.json).toMatchObject({ status: 'creating', amount: 12000, currency: 'USD' });
    // الرد اتبعت والـ row لسه «creating» ← PayPal اتكلم بعد الرد (waitUntil/الـ Cron)، مش جوه الطلب.
    expect((await req('POST', '/paylinks', 'admin', { invoice_id: invoiceId })).status).toBe(409); // لينك واحد شغال للفاتورة
    await settle();
    const link = await env.DB.prepare('SELECT * FROM payment_links WHERE invoice_id = ?1').bind(invoiceId).first<Record<string, any>>();
    expect(link).toMatchObject({ status: 'open', url: 'https://www.sandbox.paypal.com/invoice/p/#INV2-FAKE-0001', provider_invoice_id: 'INV2-FAKE-0001' });
    expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'paylink.opened'")).toBe(1);
    // مبعتناش أي بيانات أسرة لـ PayPal (الاسم/الإيميل/الرقم)
    const list = await req('GET', '/paylinks/families/' + familyId, 'admin');
    expect(list.json.links[0].status).toBe('open');

    invoiceState = paid();
    await poll(later(11));
    expect((await env.DB.prepare('SELECT status, provider_txn_id FROM payment_links WHERE id = ?1').bind(link!.id).first())).toMatchObject({ status: 'paid', provider_txn_id: 'PAYID-FAKE-1' });
    const pr = await env.DB.prepare('SELECT * FROM payment_requests WHERE family_id = ?1').bind(familyId).all<Record<string, any>>();
    expect(pr.results).toHaveLength(1);
    expect(pr.results[0]).toMatchObject({ status: 'pending', amount: 12000, currency: 'USD', created_by: GATEWAY_REQUEST_ACTOR });
    expect(await n('SELECT COUNT(*) AS n FROM payments WHERE family_id = ?1', familyId)).toBe(0); // مفيش دفعة من غير مراجعة بشرية
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert' AND dedupe_key = ?1", 'paylink_review:' + link!.id)).toBe(1);

    // نفس الحدث اتعاد ← مفيش طلب تاني
    const payload = (await env.DB.prepare("SELECT payload_json FROM events WHERE name = 'paylink.paid'").first<{ payload_json: string }>())!.payload_json;
    await env.DB.prepare("INSERT INTO events (id, name, payload_json, emitted_by, at, status, attempts, updated_at) VALUES (?1, 'paylink.paid', ?2, 'test', ?3, 'pending', 0, ?3)").bind(ulid(), payload, new Date().toISOString()).run();
    await settle();
    expect(await n('SELECT COUNT(*) AS n FROM payment_requests WHERE family_id = ?1', familyId)).toBe(1);
  });

  it('مبلغ مختلف أو متعلّم مدفوع برّا PayPal ← مراجعة وتنبيه، مش طلب دفعة', async () => {
    await connect();
    const { familyId, invoiceId } = await familyWithInvoice();
    await req('POST', '/paylinks', 'admin', { invoice_id: invoiceId });
    await settle();
    invoiceState = paid('100.00');
    await poll(later(11));
    expect((await env.DB.prepare('SELECT status, error FROM payment_links WHERE invoice_id = ?1').bind(invoiceId).first())).toMatchObject({ status: 'external', error: 'amount_mismatch' });
    expect(await n('SELECT COUNT(*) AS n FROM payment_requests WHERE family_id = ?1', familyId)).toBe(0);
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE type_key = 'system_alert' AND dedupe_key LIKE 'paylinks_attention:%'")).toBe(1);
  });

  it('الفاتورة اتدفعت يدوي واللينك لسه مفتوح ← بيتلغي عند PayPal', async () => {
    await connect();
    const { invoiceId } = await familyWithInvoice();
    await req('POST', '/paylinks', 'admin', { invoice_id: invoiceId });
    await settle();
    await env.DB.prepare("UPDATE invoices SET status = 'paid' WHERE id = ?1").bind(invoiceId).run();
    await poll(later(11));
    expect((await env.DB.prepare('SELECT status, error FROM payment_links WHERE invoice_id = ?1').bind(invoiceId).first())).toMatchObject({ status: 'cancelled', error: 'invoice_changed' });
    expect(calls.some((c) => c.url.endsWith('/cancel'))).toBe(true);
  });

  it('فاتورة مش دولار أو ربط مقفول ← مفيش لينك، والتسويق ممنوع', async () => {
    const { invoiceId } = await familyWithInvoice(5000, 'EGP');
    expect((await req('POST', '/paylinks', 'admin', { invoice_id: invoiceId })).status).toBe(409); // مش متفعل
    await connect();
    expect((await req('POST', '/paylinks', 'admin', { invoice_id: invoiceId })).status).toBe(409); // EGP
    expect((await req('POST', '/paylinks', 'marketing', { invoice_id: invoiceId })).status).toBe(403);
    await connect({ enabled: false });
    const usd = await familyWithInvoice();
    expect((await req('POST', '/paylinks', 'admin', { invoice_id: usd.invoiceId })).status).toBe(409);
  });
});

describe('PayPal client parsing', () => {
  it('المبالغ والروابط الموثوقة بس', () => {
    expect(parseMoney('120.00')).toBe(12000);
    expect(parseMoney('0.5')).toBe(50);
    expect(parseMoney('1e3')).toBeNull();
    expect(formatMoney(12345)).toBe('123.45');
    expect(trustedPayerUrl('https://www.sandbox.paypal.com/invoice/p/#X', 'sandbox')).toBeTruthy();
    expect(trustedPayerUrl('https://www.paypal.com.evil.test/x', 'live')).toBeNull();
    expect(trustedPayerUrl('https://www.paypal.com/invoice/p/#X', 'sandbox')).toBeNull();
  });
});

// ٩ ديسمبر ٢٠٢٦ (D4 — قاموس الأسباب): paylink_state كان بيرمي لنص «حالة الرابط» في خمس حالات مختلفة.
// الحالات بقى ليها أكوادها، وكل تست هنا بيثبت إن الحارس بيرجّع كوده في حالته بالتحديد.
describe('أسباب لينك الدفع المنفصلة', () => {
  it('مفيش ربط أو الربط مقفول ← paylink_not_configured', async () => {
    const { invoiceId } = await familyWithInvoice();
    const create = await req('POST', '/paylinks', 'admin', { invoice_id: invoiceId });
    expect(create.status).toBe(409);
    expect(create.json.error.reason).toBe('paylink_not_configured');
    const test = await req('POST', '/paylinks/connection/test', 'owner');
    expect(test.status).toBe(409);
    expect(test.json.error.reason).toBe('paylink_not_configured');
    // الربط موجود بس مقفول بالسويتش ← نفس السبب (مفيش إعداد شغال)
    await connect({ enabled: false });
    const usd = await familyWithInvoice();
    const off = await req('POST', '/paylinks', 'admin', { invoice_id: usd.invoiceId });
    expect(off.status).toBe(409);
    expect(off.json.error.reason).toBe('paylink_not_configured');
  });

  it('فاتورة مش دولار أو مفيش متبقي ← paylink_invoice_not_eligible', async () => {
    await connect();
    const egp = await familyWithInvoice(5000, 'EGP');
    const notUsd = await req('POST', '/paylinks', 'admin', { invoice_id: egp.invoiceId });
    expect(notUsd.status).toBe(409);
    expect(notUsd.json.error.reason).toBe('paylink_invoice_not_eligible');
    const full = await familyWithInvoice();
    await env.DB.prepare("UPDATE invoices SET status = 'paid' WHERE id = ?1").bind(full.invoiceId).run();
    const noBalance = await req('POST', '/paylinks', 'admin', { invoice_id: full.invoiceId });
    expect(noBalance.status).toBe(409);
    expect(noBalance.json.error.reason).toBe('paylink_invoice_not_eligible');
  });

  it('فيه لينك شغال للفاتورة، أو اللينك مش مفتوح ← paylink_already_open', async () => {
    await connect();
    const { invoiceId } = await familyWithInvoice();
    const first = await req('POST', '/paylinks', 'admin', { invoice_id: invoiceId });
    expect(first.status).toBe(202);
    const second = await req('POST', '/paylinks', 'admin', { invoice_id: invoiceId });
    expect(second.status).toBe(409);
    expect(second.json.error.reason).toBe('paylink_already_open');
    // لينك اتلغى خلاص ميتلغاش تاني — نفس السبب، لأن الإجراء مش متاح على حالته
    await env.DB.prepare("UPDATE payment_links SET status = 'cancelled' WHERE invoice_id = ?1").bind(invoiceId).run();
    const cancel = await req('POST', '/paylinks/' + first.json.id + '/cancel', 'admin');
    expect(cancel.status).toBe(409);
    expect(cancel.json.error.reason).toBe('paylink_already_open');
  });
});

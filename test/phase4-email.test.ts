// معيار تمام المرحلة ٤ (الإيميل): ربط Gmail من الإعدادات (OAuth — قاعدة v2.3)، متابعة أرقام +1 بعد ما الواتساب يسكت،
// احترام «ماتتواصلوش معايا»، لينك إلغاء موقّع، ومفيش تكرار لو الـ Cron اتشغل مرتين. كل البيانات وهمية. مفيش شبكة.
import { env } from 'cloudflare:test';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runOutbox } from '../src/worker/outbox';
import { runJobs, runJobBatch, JOB_LEASE_MS } from '../src/worker/jobs';
import { runDaily, runEvery5m } from '../src/worker/cron';
import { b64url } from '../src/shared/crypto';
import { ulid } from '../src/shared/ulid';
import { setGmailFetcher } from '../src/modules/email/connection';
import { buildMime } from '../src/integrations/gmail';
import { signLink } from '../src/worker/signed-links';
import { createCard, frt, n, req as baseReq, resetFamilies } from './support/families-harness';
import { ORIGIN } from './support/harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';

const key = b64url(new Uint8Array(32).fill(71));
const local: Env = { ...env, APP_ENV: 'local', INTEGRATION_ENC_KEY: key };
const req = (method: string, path: string, role: Role | null, body?: unknown) => baseReq(method, path, role, body, local);
const sent: { to: string; subject: string; text: string; unsub: string | null }[] = [];
let seq = 800;

function decode(raw: string) {
  const mime = new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)));
  const [head, body] = mime.split('\r\n\r\n');
  const h = (name: string) => head!.split('\r\n').find((l) => l.startsWith(name + ': '))?.slice(name.length + 2) ?? null;
  const text = new TextDecoder().decode(Uint8Array.from(atob(body!.replace(/\r\n/g, '')), (ch) => ch.charCodeAt(0)));
  return { to: h('To')!, subject: h('Subject')!, text, unsub: h('List-Unsubscribe') };
}
async function google(url: string, init: RequestInit): Promise<Response> {
  const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  if (url.includes('oauth2.googleapis.com/token')) {
    const p = new URLSearchParams(String(init.body));
    if (p.get('grant_type') === 'authorization_code') return j({ refresh_token: 'fake-refresh', access_token: 'a', scope: 'https://www.googleapis.com/auth/gmail.send' });
    return j({ access_token: 'fake-access' });
  }
  if (url.includes('/messages/send')) { sent.push(decode(JSON.parse(String(init.body)).raw)); return j({ id: 'msg' + sent.length }); }
  return j({}, 404);
}
describe('#38/t24: the Gmail link job respects the staging outbound guard', () => {
  it('never calls Google on staging without STAGING_OUTBOUND_ENABLED, and links with it', async () => {
    const stagingOff: Env = { ...local, APP_ENV: 'staging' };
    const stagingOn: Env = { ...local, APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: 'yes' };
    const link = async (e: Env) => {
      const rq = (m: string, p: string, b?: unknown) => baseReq(m, p, 'owner', b, e);
      expect((await rq('POST', '/email/connection/client', { client_id: '123456789-abcdefghijklmnop.apps.googleusercontent.com', client_secret: 'FAKE-secret-123456', from_address: 'academy@example.test', from_name: 'Wahy Academy' })).status).toBe(200);
      const start = await rq('POST', '/email/connection/start', { redirect_uri: ORIGIN + '/' });
      const state = new URL(start.json.url).searchParams.get('state')!;
      expect((await rq('POST', '/email/connection/finish', { code: 'fake-auth-code-1234', state })).status).toBe(200);
      for (let i = 0; i < 4; i++) { await runOutbox(e, frt, new Date()); await runJobs(e, frt, new Date(), 20); }
      return rq('GET', '/email/connection');
    };
    const spy = vi.fn(google);
    setGmailFetcher(spy);
    try {
      const off = await link(stagingOff);
      expect(off.json.linked).not.toBe(true);
      expect(spy).not.toHaveBeenCalled();
      const on = await link(stagingOn);
      expect(on.json).toMatchObject({ linked: true });
      expect(spy).toHaveBeenCalled();
    } finally {
      setGmailFetcher(google);
    }
  });
});
async function setting(k: string, v: number) {
  await env.DB.prepare('DELETE FROM settings WHERE key = ?1').bind(k).run();
  await env.DB.prepare('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)').bind(ulid(), k, JSON.stringify(v), new Date().toISOString()).run();
}
async function linkGmail() {
  expect((await req('POST', '/email/connection/client', 'owner', { client_id: '123456789-abcdefghijklmnop.apps.googleusercontent.com', client_secret: 'FAKE-secret-123456', from_address: 'academy@example.test', from_name: 'Wahy Academy' })).status).toBe(200);
  const start = await req('POST', '/email/connection/start', 'owner', { redirect_uri: ORIGIN + '/' });
  const state = new URL(start.json.url).searchParams.get('state')!;
  expect((await req('POST', '/email/connection/finish', 'owner', { code: 'fake-auth-code-1234', state })).status).toBe(200);
  await settle();
  expect((await req('GET', '/email/connection', 'owner')).json).toMatchObject({ linked: true, from_address: 'academy@example.test' });
}
const settle = async (now = new Date()) => { for (let i = 0; i < 4; i++) { await runOutbox(local, frt, now); await runJobs(local, frt, now, 20); } };
const days = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
async function usFamily(opts: { quietDays?: number; optOut?: boolean; email?: string | null } = {}) {
  const c = await createCard('+1212555' + String(++seq).padStart(4, '0'), opts.email === null ? { email: null } : { email: opts.email ?? `parent${seq}@example.test` });
  const at = days(opts.quietDays ?? 8);
  await env.DB.prepare('INSERT INTO whatsapp_windows (id, family_id, last_client_msg_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?3, ?3)').bind(ulid(), c.family.id, at).run();
  if (opts.optOut) await env.DB.prepare('UPDATE families SET contact_opt_out = 1 WHERE id = ?1').bind(c.family.id).run();
  return c.family.id;
}
const daily = async (now = new Date()) => { await runDaily(local, frt, now); await runEvery5m(local, frt, now); await settle(now); };

beforeAll(resetFamilies);
beforeEach(async () => {
  sent.length = 0;
  await resetFamilies();
  await env.DB.batch(['email_log', 'gmail_credentials', 'jobs', 'event_handlers_done', 'events'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  for (const k of ['crm_sales.email_followup_enabled']) await setting(k, 1);
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network forbidden'));
  setGmailFetcher(google);
});
afterEach(async () => {
  setGmailFetcher(undefined);
  await env.DB.prepare("DELETE FROM settings WHERE key = 'crm_sales.email_followup_enabled'").run();
  try { expect(globalThis.fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); }
});

describe('ربط Gmail من الإعدادات', () => {
  it('المالك بس، والسر مبيرجعش، والتوكن متشفر', async () => {
    expect((await req('GET', '/email/connection', 'admin')).status).toBe(403);
    expect((await req('POST', '/email/connection/client', 'admin', { client_id: 'x' })).status).toBe(403);
    await linkGmail();
    const row = await env.DB.prepare('SELECT client_secret_ciphertext, refresh_token_ciphertext FROM gmail_credentials').first<Record<string, string>>();
    expect(JSON.stringify(row)).not.toMatch(/FAKE-secret|fake-refresh/);
    expect(JSON.stringify((await req('GET', '/email/connection', 'owner')).json)).not.toMatch(/FAKE-secret|fake-refresh/);
  });
});

describe('متابعة أرقام +1 بالإيميل', () => {
  it('بعد N يوم سكوت بس، ومش لـ opt-out أو من غير إيميل، ومن غير تكرار', async () => {
    await linkGmail();
    const quiet = await usFamily();
    const fresh = await usFamily({ quietDays: 2 });
    const optOut = await usFamily({ optOut: true });
    const noMail = await usFamily({ email: null });
    await daily();
    await daily(); // الـ Cron اتشغل مرتين في نفس اليوم
    expect(await n("SELECT COUNT(*) AS n FROM email_log WHERE family_id = ?1 AND kind = 'followup'", quiet)).toBe(1);
    for (const f of [fresh, optOut, noMail]) expect(await n('SELECT COUNT(*) AS n FROM email_log WHERE family_id = ?1', f)).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toMatch(/^parent\d+@example\.test$/);
    expect(sent[0]!.unsub).toMatch(/^<https:\/\/wahy\.test\/unsubscribe\?t=/);
    expect(sent[0]!.text).toContain('https://wahy.test/unsubscribe?t=');
    // مفيش عنوان ولا نص في السجل
    expect(JSON.stringify(await env.DB.prepare('SELECT * FROM email_log').all())).not.toContain('@example.test');
  });

  it('does not replay an unconfirmed delivery after the provider accepted it', async () => {
    await linkGmail(); const f = await usFamily();
    setGmailFetcher(async (url, init) => {
      const response = await google(url, init);
      if (url.includes('/messages/send')) throw Error('response lost after acceptance');
      return response;
    });
    await daily();
    expect(sent).toHaveLength(1);
    expect(await env.DB.prepare('SELECT status,last_error,attempts,sent_at FROM email_log WHERE family_id=?1').bind(f).first()).toMatchObject({status:'failed',last_error:'delivery_unconfirmed',attempts:1,sent_at:null});
    setGmailFetcher(google); const later = new Date(Date.now()+60*60_000);
    await runEvery5m(local,frt,later); await settle(later);
    expect(sent).toHaveLength(1);
  });

  it('does not replay when the worker loses its lease after provider acceptance', async () => {
    await linkGmail(); const f = await usFamily(); let recovered = false;
    setGmailFetcher(async (url, init) => {
      const response = await google(url,init);
      if (url.includes('/messages/send')) {
        const job = await env.DB.prepare("SELECT id FROM jobs WHERE type='email.send' AND status='running'").first<{id:string}>();
        expect(job).not.toBeNull();
        expect(await runJobBatch(local,frt,job!.id,new Date(Date.now()+JOB_LEASE_MS+60_000))).toBe('done'); recovered = true;
      }
      return response;
    });
    await daily(); expect(recovered).toBe(true); expect(sent).toHaveLength(1);
    expect(await env.DB.prepare('SELECT status,last_error,attempts,sent_at FROM email_log WHERE family_id=?1').bind(f).first()).toMatchObject({status:'failed',last_error:'delivery_unconfirmed',attempts:1,sent_at:null});
    setGmailFetcher(google); const later = new Date(Date.now()+60*60_000);
    await runEvery5m(local,frt,later); await settle(later); expect(sent).toHaveLength(1);
  });

  it('retries a definitive rate-limit rejection and records the confirmed send', async () => {
    await linkGmail(); const f = await usFamily();
    setGmailFetcher(async (url,init) => url.includes('/messages/send') ? new Response('{}',{status:429}) : google(url,init));
    await daily(); expect(sent).toHaveLength(0);
    expect(await env.DB.prepare('SELECT status,last_error,attempts FROM email_log WHERE family_id=?1').bind(f).first()).toMatchObject({status:'queued',last_error:'rate_limited',attempts:1});
    setGmailFetcher(google); const later = new Date(Date.now()+60*60_000);
    await runEvery5m(local,frt,later); await settle(later); expect(sent).toHaveLength(1);
    expect(await env.DB.prepare('SELECT status,last_error,attempts FROM email_log WHERE family_id=?1').bind(f).first()).toMatchObject({status:'sent',last_error:null,attempts:2});
  });

  it('ولي الأمر رد على الواتساب قبل الإرسال ← الإيميل بيتخطى', async () => {
    await linkGmail();
    const f = await usFamily();
    await runDaily(local, frt, new Date());
    await env.DB.prepare('UPDATE whatsapp_windows SET last_client_msg_at = ?2 WHERE family_id = ?1').bind(f, new Date(Date.now() + 1000).toISOString()).run();
    await runEvery5m(local, frt, new Date()); await settle();
    expect(await env.DB.prepare('SELECT status, skip_reason FROM email_log WHERE family_id = ?1').bind(f).first()).toMatchObject({ status: 'skipped', skip_reason: 'replied' });
    expect(sent).toHaveLength(0);
  });

  it('لينك الإلغاء الموقّع بيعلّم «ماتتواصلوش معايا» على الكارت، والتوكن المزور مرفوض', async () => {
    const f = await usFamily();
    expect((await req('POST', '/email/unsubscribe', null, { t: f + '.' + 'A'.repeat(43) })).status).toBe(401);
    const t = await signLink(local, 'unsubscribe', f);
    const r = await req('POST', '/email/unsubscribe', null, { t });
    expect(r.status).toBe(200);
    await settle();
    expect(await n('SELECT contact_opt_out AS n FROM families WHERE id = ?1', f)).toBe(1);
    // تاني مرة: idempotent
    expect((await req('POST', '/email/unsubscribe', null, { t })).status).toBe(200);
    await settle();
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'families' AND entity_id = ?1 AND action = 'opt_out'", f)).toBe(1);
    // لينك دخول البوابة مينفعش يتستخدم كإلغاء (غرض مختلف)
    const portal = await signLink(local, 'portal_login', f);
    expect((await req('POST', '/email/unsubscribe', null, { t: portal })).status).toBe(401);
  });

  it('قالب تسويقي من غير لينك إلغاء مرفوض، والقوالب للإدارة بس', async () => {
    expect((await req('GET', '/email/templates', 'sales')).status).toBe(403);
    expect((await req('PATCH', '/email/templates/followup_1', 'admin', { subject: 'Hi', body: 'no link here' })).status).toBe(400);
    // PATCH = دمج جزئي: تعديل العنوان لوحده مايمسحش المتن (كان بيترفض 400 قبل كده)
    const before = (await req('GET', '/email/templates', 'admin')).json as { templates: { template_key: string; body: string }[] };
    const oldBody = before.templates.find((t) => t.template_key === 'followup_1')!.body;
    const onlySubject = await req('PATCH', '/email/templates/followup_1', 'admin', { subject: 'عنوان جديد {parent_first_name}' });
    expect(onlySubject.status).toBe(200);
    const after = (await req('GET', '/email/templates', 'admin')).json as { templates: { template_key: string; subject: string; body: string }[] };
    expect(after.templates.find((t) => t.template_key === 'followup_1')).toMatchObject({ subject: 'عنوان جديد {parent_first_name}', body: oldBody });
    const ok = await req('PATCH', '/email/templates/followup_1', 'admin', { subject: 'Hi {parent_first_name}', body: 'Hello {parent_first_name}\n\n{unsubscribe_link}' });
    expect(ok.status).toBe(200);
  });
});

describe('MIME', () => {
  it('الهيدر بسطر جديد بيترفض (header injection)، والعربي بيتشفر', () => {
    expect(() => buildMime({ fromAddress: 'a@example.test', fromName: null, to: 'b@example.test', subject: 'x\r\nBcc: c@example.test', text: 'x' })).toThrow();
    expect(() => buildMime({ fromAddress: 'a@example.test', fromName: null, to: 'b@example.test\r\nBcc: c@x.test', subject: 'x', text: 'x' })).toThrow();
    expect(buildMime({ fromAddress: 'a@example.test', fromName: 'أكاديمية وحي', to: 'b@example.test', subject: 'سلام', text: 'x' })).toMatch(/Subject: =\?UTF-8\?B\?/);
  });
});

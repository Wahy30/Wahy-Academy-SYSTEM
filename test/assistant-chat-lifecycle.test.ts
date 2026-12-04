// audit-28 متوسط: شات المساعد المتأخر بعد تعطيل الحساب، والمسح أثناء التنفيذ. بيانات وهمية.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runOutbox } from '../src/worker/outbox';
import { runJobs } from '../src/worker/jobs';
import { b64url } from '../src/shared/crypto';
import { AiUnavailable, setFakeAssistantModel } from '../src/integrations/workers-ai';
import { createCard, frt, req as baseReq, resetFamilies } from './support/families-harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';

const local: Env = { ...env, APP_ENV: 'local', INTEGRATION_ENC_KEY: b64url(new Uint8Array(32).fill(43)) };
const req = (method: string, path: string, role: Role | null, body?: unknown) => baseReq(method, path, role, body, local);
const settle = async () => { for (let i = 0; i < 4; i++) { await runOutbox(local, frt, new Date()); await runJobs(local, frt, new Date(), 20); } };

beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare("DELETE FROM settings WHERE key LIKE 'integrations.ai%'").run();
  await env.DB.prepare("INSERT INTO settings (id, key, value_json, created_at, updated_at) VALUES ('st_ai_lc', 'integrations.ai_enabled', '1', ?1, ?1)").bind(new Date().toISOString()).run();
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network forbidden'));
});
afterEach(async () => {
  setFakeAssistantModel(undefined);
  await env.DB.prepare('UPDATE users SET active = 1').run();
  vi.restoreAllMocks();
});

describe('دورة حياة شات المساعد', () => {
  it('حساب اتعطل بعد ما السؤال اتحط في الطابور ← مفيش نداء للموديل والصف بيفشل', async () => {
    const model = vi.fn(async () => '{"tool":"none"}');
    setFakeAssistantModel({ complete: model });
    // السؤال بيتحط في الطابور بدون ما نسيب الـ job يشتغل: صف pending + job في الطابور، وبعدين الحساب يتعطل.
    const uid = (await env.DB.prepare("SELECT id FROM users WHERE role = 'teacher' LIMIT 1").first<{ id: string }>())!.id;
    const at = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO assistant_chats (id, user_id, question, status, created_at, updated_at) VALUES ('chat_lc1', ?1, 'إزاي أكتب تقرير؟', 'pending', ?2, ?2)").bind(uid, at),
      env.DB.prepare("INSERT INTO jobs (id, type, payload_json, cursor, status, progress, attempts, created_at, created_by, updated_at) VALUES ('job_lc1', 'assistant.chat', '{\"chatId\":\"chat_lc1\"}', NULL, 'queued', 0, 0, ?1, ?2, ?1)").bind(at, uid),
      env.DB.prepare('UPDATE users SET active = 0 WHERE id = ?1').bind(uid),
    ]);
    await settle();
    expect(model).not.toHaveBeenCalled();
    const row = await env.DB.prepare("SELECT status, answer, failure_reason FROM assistant_chats WHERE 1=1").first<{ status: string; answer: string | null; failure_reason: string | null }>();
    expect(row?.status).toBe('failed');
    expect(row?.failure_reason).toBe('inactive');
    const usage = await env.DB.prepare('SELECT COALESCE(SUM(calls), 0) AS c, COALESCE(SUM(neurons), 0) AS n FROM assistant_usage').first<{ c: number; n: number }>();
    expect(usage).toEqual({ c: 0, n: 0 }); // السؤال المتخطي مبيتحسبش على الحد اليومي (الشحن بيحصل مع نداء الموديل بس)
  });

  it('حساب اتعطل أثناء تنفيذ الموديل ← الرد مبيتكتبش والصف بيفشل', async () => {
    setFakeAssistantModel({ async complete(p) {
      await env.DB.prepare('UPDATE users SET active = 0').run(); // الحساب اتعطل وقت النداء
      return p.endsWith('JSON:') ? '{"tool":"none"}' : 'رد المفروض ميتكتبش';
    } });
    expect((await req('POST', '/assistant/chat', 'teacher', { question: 'سؤال' })).status).toBe(202);
    await settle();
    const row = await env.DB.prepare('SELECT status, answer FROM assistant_chats').first<{ status: string; answer: string | null }>();
    expect(row).toEqual({ status: 'failed', answer: null });
    expect((await env.DB.prepare('SELECT COALESCE(SUM(calls), 0) AS c FROM assistant_usage').first<{ c: number }>())!.c).toBe(0); // مفيش شحن لرد ماتكتبش
  });

  it('مسح الشات أثناء تنفيذ الرد ← نص الرد مبيتكتبش تاني على الصف المحذوف', async () => {
    setFakeAssistantModel({ async complete(p) {
      if (!p.endsWith('JSON:')) await req('POST', '/assistant/chat/clear', 'teacher', {}); // المستخدم مسح الشات وقت الرد
      return p.endsWith('JSON:') ? '{"tool":"none"}' : 'رد خاص بالمستخدم';
    } });
    expect((await req('POST', '/assistant/chat', 'teacher', { question: 'سؤال خاص' })).status).toBe(202);
    await settle();
    const rows = (await env.DB.prepare("SELECT answer, question, deleted_at FROM assistant_chats WHERE 1=1").all<{ answer: string | null; question: string; deleted_at: string | null }>()).results;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.deleted_at).not.toBeNull();
    expect(rows[0]!.answer).toBeNull();
    expect((await env.DB.prepare('SELECT COALESCE(SUM(calls), 0) AS c FROM assistant_usage').first<{ c: number }>())!.c).toBe(0); // مفيش شحن لرد ماتكتبش
  });

  it('فشل الموديل في خطوة التوجيه (متكرر) ← الصف بيتقفل failed بعد المحاولات، مبيفضلش pending', async () => {
    setFakeAssistantModel({ async complete() { throw new AiUnavailable(); } });
    expect((await req('POST', '/assistant/chat', 'teacher', { question: 'سؤال' })).status).toBe(202);
    for (let i = 0; i < 8; i++) {
      const t = new Date(Date.now() + (i + 1) * 3_600_000);
      await runOutbox(local, frt, t); await runJobs(local, frt, t, 20);
    }
    const row = await env.DB.prepare('SELECT status, failure_reason FROM assistant_chats').first<{ status: string; failure_reason: string | null }>();
    expect(row?.status).toBe('failed');
    expect(row?.failure_reason).toBe('unavailable');
  });

  // سبب الفشل كود من قائمة ثابتة بس — مفيش أي نص من السؤال أو الرد في العمود.
  it('الذكاء الاصطناعي مقفول ← failed بسبب ai_disabled من غير نداء، والعمود كود بس', async () => {
    const model = vi.fn(async () => 'x');
    setFakeAssistantModel({ complete: model });
    // صف pending + job في الطابور، والذكاء الاصطناعي بيتقفل قبل ما الـ job يشتغل.
    const uid = (await env.DB.prepare("SELECT id FROM users WHERE role = 'teacher' LIMIT 1").first<{ id: string }>())!.id;
    const at = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO assistant_chats (id, user_id, question, status, created_at, updated_at) VALUES ('chat_lc9', ?1, 'سؤال سري جدًا', 'pending', ?2, ?2)").bind(uid, at),
      env.DB.prepare("INSERT INTO jobs (id, type, payload_json, cursor, status, progress, attempts, created_at, created_by, updated_at) VALUES ('job_lc9', 'assistant.chat', '{\"chatId\":\"chat_lc9\"}', NULL, 'queued', 0, 0, ?1, ?2, ?1)").bind(at, uid),
      env.DB.prepare("UPDATE settings SET value_json = '0' WHERE key = 'integrations.ai_enabled'"),
    ]);
    await settle();
    expect(model).not.toHaveBeenCalled();
    const row = await env.DB.prepare('SELECT status, failure_reason FROM assistant_chats').first<{ status: string; failure_reason: string | null }>();
    expect(row).toEqual({ status: 'failed', failure_reason: 'ai_disabled' });
    expect(row!.failure_reason).toMatch(/^[a-z_]+$/);
  });

  it('سؤال نجح ← failure_reason فاضي', async () => {
    setFakeAssistantModel({ complete: async () => '{"tool":"none"}' });
    expect((await req('POST', '/assistant/chat', 'teacher', { question: 'سؤال' })).status).toBe(202);
    await settle();
    const row = await env.DB.prepare('SELECT status, failure_reason FROM assistant_chats').first<{ status: string; failure_reason: string | null }>();
    expect(row?.status).toBe('ready');
    expect(row?.failure_reason).toBeNull();
  });

  it('D-ADD-02: الأداة بتاخد الاسم الحقيقي اللي المستخدم كتبه حتى لو الموديل رجّع placeholder', async () => {
    await createCard('+12025550191', { parent_name: 'هبة توفيق' });
    const prompts: string[] = [];
    setFakeAssistantModel({ async complete(p) { prompts.push(p); return p.endsWith('JSON:') ? '{"tool":"find_family","args":{"name":"[اسم]"}}' : 'الأسرة موجودة.'; } });
    expect((await req('POST', '/assistant/chat', 'admin', { question: 'إيه تفاصيل أسرة هبة توفيق؟' })).status).toBe(202);
    await settle();
    const second = prompts.find((p) => !p.endsWith('JSON:'))!;
    expect(second).toContain('call back'); // البحث اتنفّذ بالاسم الحقيقي فلقى الكارت، مش placeholder
    const row = await env.DB.prepare('SELECT answer FROM assistant_chats').first<{ answer: string | null }>();
    expect(row!.answer).not.toMatch(/[[\]]/);
  });

  it('رد الموديل فيه رمز اسم خام ← الرد المخزن مفيهوش أقواس ولا رمز', async () => {
    setFakeAssistantModel({ complete: async (p) => (p.endsWith('JSON:') ? '{"tool":"none"}' : 'كارت أسرة [IICLQ0[اسم]٢] و [IICLQ0اسم١] موجود') });
    expect((await req('POST', '/assistant/chat', 'teacher', { question: 'كارت أسرة هبة توفيق فين؟' })).status).toBe(202);
    await settle();
    const row = await env.DB.prepare('SELECT answer FROM assistant_chats').first<{ answer: string | null }>();
    expect(row?.answer).toBeTruthy();
    expect(row!.answer).not.toMatch(/[[\]]/);
    expect(row!.answer).not.toMatch(/IICLQ0|اسم[٠-٩0-9]/);
    expect((row?.answer ?? '').match(/الاسم محجوب/g)).toHaveLength(1); // ممنوع التكرار
  });

  it('الحد اليومي: الشحن المرحّل من نداء التوجيه بيتحسب في فحص نداء الرد (نفس الـ job)', async () => {
    const LIMIT = 26;
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
    await env.DB.prepare('INSERT INTO assistant_usage (day, neurons, calls, updated_at) VALUES (?1, ?2, 1, ?3)').bind(day, 8000 - LIMIT, new Date().toISOString()).run(); // الحد الافتراضي ٨٠٠٠: المتبقي = LIMIT
    const model = vi.fn(async (p: string) => (p.endsWith('JSON:') ? '{"tool":"none"}' : 'رد'));
    setFakeAssistantModel({ complete: model });
    expect((await req('POST', '/assistant/chat', 'teacher', { question: 'سؤال' })).status).toBe(202);
    await settle();
    const u = await env.DB.prepare('SELECT neurons AS n FROM assistant_usage').first<{ n: number }>();
    expect(model).toHaveBeenCalledTimes(1); // التوجيه اتشحن (ترحيل) فالرد اتمنع بدل ما الاتنين يعدّوا على نفس الرصيد
    expect(u!.n).toBeLessThanOrEqual(8000);
  });

  it('نداء موديل فاشل مبيتشحنش على الحد اليومي', async () => {
    setFakeAssistantModel({ async complete() { throw new AiUnavailable(); } });
    await req('POST', '/assistant/chat', 'teacher', { question: 'سؤال' });
    await settle();
    const u = await env.DB.prepare('SELECT COALESCE(SUM(calls), 0) AS c FROM assistant_usage').first<{ c: number }>();
    expect(u!.c).toBe(0);
  });

  it('سياسة الشحن: التوجيه نجح والرد فشل نهائيًا ← مفيش شحن لسؤال من غير رد', async () => {
    setFakeAssistantModel({ async complete(p) { if (p.endsWith('JSON:')) return '{"tool":"none"}'; throw new AiUnavailable(); } });
    expect((await req('POST', '/assistant/chat', 'teacher', { question: 'سؤال' })).status).toBe(202);
    for (let i = 0; i < 8; i++) {
      const t = new Date(Date.now() + (i + 1) * 3_600_000);
      await runOutbox(local, frt, t); await runJobs(local, frt, t, 20);
    }
    expect((await env.DB.prepare('SELECT status FROM assistant_chats').first<{ status: string }>())?.status).toBe('failed');
    const u = await env.DB.prepare('SELECT COALESCE(SUM(calls), 0) AS c FROM assistant_usage').first<{ c: number }>();
    expect(u!.c).toBe(0);
  });
});

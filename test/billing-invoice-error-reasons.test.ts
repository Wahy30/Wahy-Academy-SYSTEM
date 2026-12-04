import { expectErrorBody } from './support/reason-body';
// دفعة رسائل الخطأ ١ — مسارات الفواتير (مسودة + إصدار): كل رفض بيأكد السبب المنظم بالاسم عبر HTTP حقيقي.
// بيانات وهمية فقط. الكود والرسالة زي ما هما؛ الإضافة هي reason.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { call } from './support/harness';

const at = '2026-11-15T12:00:00.000Z';
const drafts = '/api/billing/invoice-drafts';
const stmt = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
const run = (sql: string, ...args: unknown[]) => stmt(sql, ...args).run();

beforeEach(async () => {
  // مخلفات الفواتير من اختبار لاختبار بتمنع حذف الأسر (FK)، وفيه triggers بتمنع مسح المسودات المصدرة
  const trgs = (await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger'").all()).results as { name: string; sql: string }[];
  if (trgs.length) await env.DB.batch(trgs.map((t) => env.DB.prepare('DROP TRIGGER ' + t.name)));
  for (const t of ['payment_request_allocations', 'payment_allocations', 'credit_applications', 'credit_notes', 'invoice_notes', 'payment_links', 'invoice_issuances', 'invoice_draft_requests', 'invoice_draft_history', 'invoice_draft_lines', 'invoice_drafts', 'invoice_lines', 'invoices', 'journal_lines', 'journal_entries']) await run('DELETE FROM ' + t);
  if (trgs.length) await env.DB.batch(trgs.map((t) => env.DB.prepare(t.sql)));
  await resetFamilies();
  // مصدر الفواتير في الدفتر لازم يكون مفعّل عشان الإصدار يوصل لمنطق الفاتورة نفسه
  await run("UPDATE financial_source_types SET active=1 WHERE code IN ('invoice','payment')");
});

let phone = 240;
async function family() {
  phone++;
  if (phone > 299) throw Error('fictional phone range exhausted');
  return (await createCard('+1202555' + String(phone).padStart(4, '0'))).family.id;
}

async function fixture() {
  const f = await family(), t = ulid(), child = ulid(), sub = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake QA Teacher','male',600,?2,?2)", t, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake QA Child',?3,?3)", child, f, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)", sub, child, f, t, at);
  return { f, sub };
}
type Fx = Awaited<ReturnType<typeof fixture>>;

const draftOf = (x: Fx, over: Record<string, unknown> = {}) => ({
  family_id: x.f, period_start: '2026-01-01', period_end: '2026-02-01', due_date: '2026-01-01', currency: 'USD',
  discount: { mode: 'amount', value: 0 },
  lines: [{ subscription_id: x.sub, currency: 'USD', amount: 1000, discount: { mode: 'amount', value: 0 } }],
  ...over,
});
const body = (x: Fx, over: Record<string, unknown> = {}) => ({ idempotency_key: crypto.randomUUID(), ...draftOf(x, over) });

async function create(x: Fx, over: Record<string, unknown> = {}) {
  const r = await call(frt, 'POST', drafts, { role: 'admin', body: body(x, over) });
  expect(r.status).toBe(200);
  return (await r.json<{ draft_id: string }>()).draft_id;
}
async function fail(promise: Promise<Response>, status: number, message: string, reason: string) {
  const r = await promise;
  expect(r.status).toBe(status);
  // قرار أحمد 4 Dec 2026: التأكيد على السبب بالاسم + إن message = نص السبب العربي (مصدر واحد)، مش على نص إنجليزي.
  const j = await r.json<{ error: { code: string } }>();
  expectErrorBody(j, j.error.code, message, reason);
}

describe('أسباب رفض مسودات الفواتير', () => {
  it('مسودة من غير بنود ترجع field_invalid_format', async () => {
    const x = await fixture();
    await fail(call(frt, 'POST', drafts, { role: 'admin', body: body(x, { lines: [] }) }), 400, 'invalid invoice draft', 'field_invalid_format');
  });

  it('نفس الاشتراك مرتين في المسودة ترجع duplicate_record', async () => {
    const x = await fixture();
    const line = { subscription_id: x.sub, currency: 'USD', amount: 500, discount: { mode: 'amount', value: 0 } };
    await fail(call(frt, 'POST', drafts, { role: 'admin', body: body(x, { lines: [line, line] }) }), 400, 'duplicate subscription or mixed currency', 'duplicate_record');
  });

  it('تعديل مسودة مش موجودة يرجع invalid_state', async () => {
    const x = await fixture();
    const missing = ulid();
    await fail(
      call(frt, 'POST', drafts + '/' + missing + '/revise', { role: 'admin', body: { draft_id: missing, reason_code: 'correction', draft: draftOf(x) } }),
      404, 'draft unavailable', 'invalid_state',
    );
  });

  it('تعديل فترة المسودة يرجع record_changed', async () => {
    const x = await fixture();
    const id = await create(x);
    await fail(
      call(frt, 'POST', drafts + '/' + id + '/revise', { role: 'admin', body: { draft_id: id, reason_code: 'correction', draft: draftOf(x, { period_start: '2026-03-01', period_end: '2026-04-01', due_date: '2026-03-01' }) } }),
      400, 'draft revision cannot change family, currency or period', 'record_changed',
    );
  });

  it('دور من غير صلاحية الترحيل يرجع not_permitted', async () => {
    const x = await fixture();
    await fail(call(frt, 'POST', drafts, { role: 'teacher', body: body(x) }), 403, 'role "teacher" lacks "billing.recordPayment"', 'not_permitted');
  });
});

describe('أسباب رفض إصدار الفواتير', () => {
  it('نفس الفترة مرتين: الفاتورة التانية ترجع duplicate_record', async () => {
    const x = await fixture();
    const a = await create(x);
    const first = await call(frt, 'POST', drafts + '/' + a + '/confirm', { role: 'admin', body: {} });
    expect(first.status).toBe(200);
    const b = await create(x);
    await fail(call(frt, 'POST', drafts + '/' + b + '/confirm', { role: 'admin', body: {} }), 409, 'invoice period already issued', 'duplicate_record');
  });

  it('إلغاء مسودة اتأكدت قبل كده يرجع invalid_state', async () => {
    const x = await fixture();
    const id = await create(x);
    expect((await call(frt, 'POST', drafts + '/' + id + '/confirm', { role: 'admin', body: {} })).status).toBe(200);
    await fail(call(frt, 'POST', drafts + '/' + id + '/cancel', { role: 'admin', body: { reason_code: 'correction' } }), 409, 'draft unavailable', 'invalid_state');
  });
});

// ٨ ديسمبر ٢٠٢٦ (قرار المالك): حارس جسم الطلب في src/shared/body.ts كان بيرجّع نص واحد مجمّع
// («فيه بيانات ناقصة أو مش صح. راجع الخانات المعلّمة.») لأربع حالات مختلفة + JSON مش مقروء،
// لأن كل رفض كان ApiError('validation', <إنجليزي>) من غير reason، وapp.ts:39 بيقع على
// ERROR_CODE_TEXT['validation']. التست ده بيثبت إن لكل حالة سببها — وكل حالة هنا **بتفشل قبل** التعديل
// لأن reason مكانش موجود خالص.
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/worker/app';
import { REASON_TEXT } from '../src/shared/reason-text';
import { frt, resetFamilies } from './support/families-harness';
import { fakeResolver, ORIGIN } from './support/harness';

beforeAll(async () => { await resetFamilies(); });

const app = createApp(frt, { resolvePrincipal: fakeResolver });
const path = '/api/billing/payments';

async function raw(body: BodyInit | null, media: string | null = 'application/json', length?: string) {
  const ctx = createExecutionContext();
  const headers = new Headers({ origin: ORIGIN, 'x-test-role': 'admin' });
  if (media !== null) headers.set('content-type', media);
  const request = new Request(ORIGIN + path, { method: 'POST', headers, body });
  if (length !== undefined) request.headers.set('content-length', length);
  const r = await app.fetch(request, env, ctx);
  await waitOnExecutionContext(ctx);
  return { status: r.status, error: ((await r.json()) as { error: { code: string; message: string; reason?: string } }).error };
}

const stream = (bytes: number) => new ReadableStream<Uint8Array>({
  start(c) { c.enqueue(new Uint8Array(bytes)); c.close(); },
});

describe('سبب الرفض في حارس جسم الطلب — حالة حالة', () => {
  it('جسم أكبر من السقف (streamed) ← body_too_large', async () => {
    const r = await raw(stream(16385));
    expect(r.status).toBe(400);
    expect(r.error.code).toBe('validation');
    expect(r.error.reason).toBe('body_too_large');
    expect(r.error.message).toBe(REASON_TEXT.body_too_large);
  });

  it('جسم فاضي ← body_empty', async () => {
    const r = await raw(null);
    expect(r.status).toBe(400);
    expect(r.error.reason).toBe('body_empty');
    expect(r.error.message).toBe(REASON_TEXT.body_empty);
  });

  it('Content-Length غلط ← content_length_invalid', async () => {
    const r = await raw('{}', 'application/json', 'abc');
    expect(r.status).toBe(400);
    expect(r.error.reason).toBe('content_length_invalid');
    expect(r.error.message).toBe(REASON_TEXT.content_length_invalid);
  });

  it('Content-Length أكبر من السقف ← content_length_invalid', async () => {
    const r = await raw('{}', 'application/json', '16385');
    expect(r.status).toBe(400);
    expect(r.error.reason).toBe('content_length_invalid');
  });

  it('نوع مش مدعوم ← media_type_unsupported', async () => {
    const r = await raw('{}', 'text/plain');
    expect(r.status).toBe(400);
    expect(r.error.reason).toBe('media_type_unsupported');
    expect(r.error.message).toBe(REASON_TEXT.media_type_unsupported);
  });

  it('JSON مش سليم ← body_not_json', async () => {
    const r = await raw('{');
    expect(r.status).toBe(400);
    expect(r.error.reason).toBe('body_not_json');
    expect(r.error.message).toBe(REASON_TEXT.body_not_json);
  });

  it('كل الأسباب دي عربي ومش النص المجمّع القديم', async () => {
    const seen: string[] = [];
    for (const r of [await raw(stream(16385)), await raw(null), await raw('{}', 'application/json', 'abc'), await raw('{}', 'text/plain'), await raw('{')]) {
      seen.push(r.error.reason as string);
      expect(/[\u0600-\u06FF]/.test(r.error.message)).toBe(true);
      expect(r.error.message).not.toBe('فيه بيانات ناقصة أو مش صح. راجع الخانات المعلّمة.');
    }
    expect(new Set(seen).size).toBe(5);
  });
});

describe('سبب رفض الأسرة غير المتاحة', () => {
  it('family_id مش موجود ← family_unavailable بنصه العربي مش invalid_state', async () => {
    const body = { family_id: '01ARZ3NDEKTSV4RRFFQ69G5FAV', amount: 100, currency: 'USD', paid_at: '2026-01-15T12:00:00.000Z', idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: '01ARZ3NDEKTSV4RRFFQ69G5FAW', amount: 100 }] };
    const r = await raw(JSON.stringify(body));
    expect(r.status).toBe(409);
    expect(r.error.code).toBe('conflict');
    expect(r.error.reason).toBe('family_unavailable');
    expect(r.error.message).toBe(REASON_TEXT.family_unavailable);
  });
});

// قرار المالك ٨ ديسمبر ٢٠٢٦: منع المسودة المكررة كان بيقول «تعذر حفظ المسودة بسبب تعارض في السجل»
// والسيرفر عارف رقم الفاتورة المانعة. الرسالة بقت تسمّي المستند.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, HttpError } from '../../../../../web/api';
import { CREATE_CONFLICT, invoiceConflictMessage } from '../client';

const response = (body: unknown, status: number) => new Response(JSON.stringify(body), { status });
const REF = 'INV/2026/00042';
afterEach(() => vi.unstubAllGlobals());

describe('رسالة منع المسودة المكررة بتسمّي المستند', () => {
  it('٤٠٩ بتفاصيل: الرسالة فيها رقم الفاتورة المانعة، مش «تعارض في السجل»', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'conflict', message: 'x', reason: 'duplicate_record', field: 'period_start', details: { existing_kind: 'invoice', existing_reference: REF } } }, 409)));
    const e = await api('POST', '/billing/invoice-drafts', {}).then(() => null, (err: unknown) => err);
    const text = invoiceConflictMessage(e);
    expect(text).toContain(REF);
    expect(text).not.toBe(CREATE_CONFLICT);
  });

  it('نص الحالة اللي الشاشة عرفتها بيفضل هو الأول', () => {
    const e = new HttpError(409, 'conflict', undefined, 'نص الحالة من الشاشة', undefined, undefined, 'draft unavailable', { existing_reference: REF });
    expect(invoiceConflictMessage(e)).toBe('نص الحالة من الشاشة');
  });

  it('تعارض من غير تفاصيل ولا نص حالة: مفيش رسالة، والشاشة بتستخدم نصها', () => {
    expect(invoiceConflictMessage(new HttpError(409, 'conflict'))).toBeUndefined();
    expect(invoiceConflictMessage(new Error('x'))).toBeUndefined();
  });
});

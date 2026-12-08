// قرار المالك ٨ ديسمبر ٢٠٢٦: السيرفر بيعرف رقم المستند اللي منع العملية، والموظف لازم يشوفه.
// قبل كده `details` كانت بتوصل من السيرفر وتتكتب في اللوج بس، واللي بيظهر «السجل ده موجود قبل كده».
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, errorText, HttpError } from '../api';
import { detailsText, ERROR_CODE_TEXT, REASON_TEXT } from '../error-text';
import { ErrorState } from '../ui/components';

const response = (body: unknown, status: number) => new Response(JSON.stringify(body), { status });
const REF = 'INV/2026/00042';
afterEach(() => vi.unstubAllGlobals());

describe('تفاصيل السيرفر (رقم المستند المانع)', () => {
  it('الجملة بتتبني من الرقم وبتفرّق بين فاتورة صادرة ومسودة نشطة', () => {
    expect(detailsText({ existing_reference: REF, existing_kind: 'invoice' })).toContain(REF);
    expect(detailsText({ existing_reference: REF, existing_kind: 'invoice' })).toContain('فاتورة صادرة');
    expect(detailsText({ existing_reference: 'D-77', existing_kind: 'draft' })).toContain('مسودة نشطة');
    // مسودة من غير رقم: مفيش جملة، والنص العام هو اللي يظهر.
    expect(detailsText({ existing_kind: 'draft' })).toBeUndefined();
    expect(detailsText(undefined)).toBeUndefined();
    expect(detailsText({ existing_reference: '   ' })).toBeUndefined();
  });

  it('الطلب بيحتفظ بالتفاصيل في HttpError، ونص الخطأ بياخد الرقم بدل النص العام', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'conflict', message: 'x', reason: 'duplicate_record', field: 'period_start', details: { existing_kind: 'invoice', existing_id: '01ABC', existing_reference: REF } } }, 409)));
    const error = await api('POST', '/billing/invoice-drafts', {}).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).details).toEqual({ existing_kind: 'invoice', existing_id: '01ABC', existing_reference: REF });
    expect(errorText(error)).toContain(REF);
    expect(errorText(error)).not.toBe(ERROR_CODE_TEXT.conflict);
  });

  it('التفاصيل اللي مش نصوص بتتشال، والطلب من غير تفاصيل بيفضل على نص السجل', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'conflict', message: 'x', reason: 'duplicate_record', details: { existing_reference: REF, weird: 5, other: null } } }, 409)));
    const error = await api('POST', '/billing/invoice-drafts', {}).then(() => null, (e: unknown) => e);
    expect((error as HttpError).details).toEqual({ existing_reference: REF });
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'conflict', message: 'x', reason: 'duplicate_record' } }, 409)));
    const plain = await api('POST', '/billing/invoice-drafts', {}).then(() => null, (e: unknown) => e);
    expect((plain as HttpError).details).toBeUndefined();
    expect(errorText(plain)).toBe(REASON_TEXT.duplicate_record);
  });
});

describe('ErrorState بيعرض الرقم', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  it('مع تفاصيل: الرقم ظاهر في التنبيه', () => {
    act(() => root.render(<ErrorState code="duplicate_record" details={{ existing_reference: REF, existing_kind: 'invoice' }} />));
    expect(host.textContent).toContain(REF);
    expect(host.textContent).toContain('فاتورة صادرة');
  });

  it('من غير تفاصيل: نص السجل زي ما هو', () => {
    act(() => root.render(<ErrorState code="duplicate_record" />));
    expect(host.textContent).toContain(REASON_TEXT.duplicate_record);
    expect(host.textContent).not.toContain(REF);
  });
});

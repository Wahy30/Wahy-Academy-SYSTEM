// دفعة رسائل الخطأ ١ (قرار أحمد النهائي 4 Dec 2026): الخادم بيبعت كود سبب، والواجهة بتحوّله لنص عربي واحد
// (إيه اللي حصل + خطوة عملية واحدة + صاحب القرار لو لازم)، وبعده النص العربي الحالي، وبعده الرسالة العامة.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, errorText, HttpError, readErrorText, READ_FAIL_TEXT } from '../api';
import { reasonText, REASON_TEXT } from '../error-text';
import { API_ERROR_REASONS } from '../../contracts/api';

const response = (body: unknown, status: number) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

describe('نص سبب الخطأ', () => {
  it('فشل القراءة مالوش نص «العملية مش مضمونة» — ده نص الكتابة بس', () => {
  expect(readErrorText(new HttpError(500, 'internal'))).toBe(READ_FAIL_TEXT);
  expect(readErrorText(new HttpError(500, 'internal'))).not.toContain('مش مضمون');
  expect(readErrorText(new HttpError(403, 'forbidden'))).toBe(errorText(new HttpError(403, 'forbidden')));
});
it('كل_كود_سبب_له_نص_عربي_واحد_من_غير_كود_داخلي', () => {
    for (const reason of API_ERROR_REASONS) {
      const text = reasonText(reason);
      expect(text).toBe(REASON_TEXT[reason]);
      expect(text!.length).toBeGreaterThan(0);
      // كود السبب بيتسجل في اللوج بس، ومبيظهرش للموظف.
      expect(text).not.toContain(reason);
      expect(text).not.toMatch(/[a-z_]{4,}/);
    }
  });

  it('النصوص_الخمسة_الأساسية_زي_ما_اتفق', () => {
    expect(reasonText('period_locked')).toBe('الشهر ده مقفول فمينفعش تتسجل فيه. لو المستند لازم يفضل في الشهر ده، كلّم المالك. ولو التاريخ نفسه غلط، راجعه مع المحاسب المسؤول.');
    expect(reasonText('not_permitted')).toBe('حسابك ملوش صلاحية يعمل العملية دي. لو محتاجها كلّم المالك أو المحاسب المسؤول.');
    expect(reasonText('duplicate_record')).toBe('السجل ده موجود قبل كده. راجع السجل الموجود قبل ما تضيفه تاني.');
    // قاعدة أحمد 4 Dec 2026: كل سبب بنص عربي واحد وخطوة إصلاح واحدة — ممنوع سببين بنفس النص.
    expect(reasonText('field_required')).toBe('فيه خانة مطلوبة فاضية. اكتبها وبعدها احفظ.');
    expect(reasonText('field_invalid_format')).toBe('القيمة في الخانة مش بالصيغة الصح. صحّحها وبعدها احفظ.');
    expect(reasonText('currency_mismatch')).toBe('العملة مختلفة عن عملة الفاتورة. اختار نفس عملة الفاتورة وبعدها كمّل.');
    expect(reasonText('unexpected')).toBe('حصل خطأ مش متوقع في النظام، والعملية دي مش مضمون إنها اتسجلت. اتأكد من السجل قبل ما تحاول تاني، ولو بتتكرر كلّم الإدارة وابعتلها وقت المحاولة.');
  });

  it('كل_سبب_في_القاموس_ليه_نص_عربي_مختلف_ومفيش_سببين_بنفس_النص', () => {
    const texts = API_ERROR_REASONS.map((r) => reasonText(r));
    for (const t of texts) expect(t).toMatch(/[\u0600-\u06FF]/);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('بيسمّي_الحقل_المعروف_من_غير_كود_داخلي', () => {
    expect(reasonText('field_required', 'name')).toBe('الاسم مطلوب. املأ الخانة المعلّمة وبعدها احفظ.');
    expect(reasonText('field_invalid_format', 'amount')).toBe('صيغة المبلغ مش مقبولة. صحّح الخانة المعلّمة وبعدها احفظ.');
    expect(reasonText('field_too_long', 'notes')).toBe('الملاحظات أطول من المسموح. اختصر النص وبعدها احفظ.');
    // حقل مش في الخريطة: مفيش اسم حقل، ومفيش كود داخلي على الشاشة.
    expect(reasonText('field_required', 'internal_field_x')).not.toContain('internal_field_x');
  });

  it('سبب_مش_معروف_بيرجع_undefined', () => {
    expect(reasonText('some_new_code')).toBeUndefined();
    expect(reasonText(undefined)).toBeUndefined();
  });
});

describe('أولوية نص الخطأ في api', () => {
  it('سبب_السيرفر_بيغلب_الرسالة_العامة', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'conflict', message: 'ledger reconciliation required before close', reason: 'period_needs_reconciliation' } }, 409)));
    const e = await api('POST', '/billing/ledger/periods/2026-05/lock', {}).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(HttpError);
    expect(errorText(e)).toBe(REASON_TEXT.period_needs_reconciliation);
    // النص الإنجليزي الحر مايوصلش للشاشة.
    expect(errorText(e)).not.toContain('ledger reconciliation');
  });

  it('من_غير_سبب_النص_العربي_الحالي_بيفضل', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'conflict', message: 'الفترة المحاسبية مغلقة' } }, 409)));
    expect(errorText(await api('POST', '/x', {}).catch((x: unknown) => x))).toBe('الفترة المحاسبية مغلقة');
  });

  it('الرسالة_العامة_بتقول_يرجع_لمين_ولو_بتتكرر', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'validation', message: 'field required' } }, 400)));
    expect(errorText(await api('POST', '/x', {}).catch((x: unknown) => x))).toBe('فيه بيانات ناقصة أو مش صح. راجع الخانات المعلّمة.');
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'internal', message: 'boom' } }, 500)));
    const text = errorText(await api('POST', '/x', {}).catch((x: unknown) => x));
    expect(text).toContain('حصل خطأ مش متوقع');
    expect(text).toContain('لو بتتكرر كلّم الإدارة');
  });

  it('رسالة_التعارض_المعتمدة_من_الشاشة_بتغلب_السبب_العام', async () => {
    const map = { 'duplicate receipt': 'السداد ده متسجل قبل كده' };
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'conflict', message: 'duplicate receipt', reason: 'duplicate_record' } }, 409)));
    expect(errorText(await api('POST', '/x', {}, undefined, map).catch((x: unknown) => x))).toBe('السداد ده متسجل قبل كده');
  });
});

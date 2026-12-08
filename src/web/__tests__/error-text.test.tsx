// دفعة رسائل الخطأ ١ (قرار أحمد النهائي 4 Dec 2026): الخادم بيبعت كود سبب، والواجهة بتحوّله لنص عربي واحد
// (إيه اللي حصل + خطوة عملية واحدة + صاحب القرار لو لازم)، وبعده النص العربي الحالي، وبعده الرسالة العامة.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, errorText, HttpError, readErrorText, READ_FAIL_TEXT } from '../api';
import { errorText as errorTextDirect, reasonText, REASON_TEXT, SERVER_MESSAGE_TEXT, serverMessageText } from '../error-text';
import { API_ERROR_REASONS } from '../../contracts/api';

const response = (body: unknown, status: number) => new Response(JSON.stringify(body), { status });
// أسماء خدمات بتتكتب لاتيني في الشاشات نفسها — مسموحة **بالاسم** (واللي مش مستخدم في القاموس بيفشل التست).
// أي تسلسل لاتيني تاني — بأي حالة أحرف — في نص عربي بيفشل، مش الأسماء الصغيرة بس.
const BRAND_NAMES = ['respond.io', 'PayPal'];
const stripBrands = (text: string) => BRAND_NAMES.reduce((out, brand) => out.split(brand).join(' '), text);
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
      expect(stripBrands(text!)).not.toMatch(/[A-Za-z]{2,}/);
    }
  });

  it('الاسم اللاتيني المسموح بالاسم بس — أي كلمة لاتينية تانية بتفشل', () => {
    expect(stripBrands('اتصال respond.io مش متاح')).not.toMatch(/[A-Za-z]{2,}/);
    expect(stripBrands('اتصال PayPal مش متاح')).not.toMatch(/[A-Za-z]{2,}/);
    // أي كلمة لاتينية تانية بتفشل، بحالة كبيرة أو صغيرة (الحارس القديم كان بيسيب الكبيرة بالصدفة).
    expect(stripBrands('اتصال stripe مش متاح')).toMatch(/[A-Za-z]{2,}/);
    expect(stripBrands('الفلتر مش مدعوم في الـAPI')).toMatch(/[A-Za-z]{2,}/);
    // القايمة مقتصرة على أسماء مستخدمة فعلًا في القاموس — مفيش استثناء بلا استخدام.
    const all = API_ERROR_REASONS.map((r) => REASON_TEXT[r]).join(' ');
    for (const brand of BRAND_NAMES) expect(all).toContain(brand);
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

// قرار 7 ديسمبر 2026: الرسائل الإنجليزية اللي بتظهر في واجهة عربية ليها نص عربي واحد في الخريطة المركزية،
// مفهرسة بنص السيرفر بالحرف وباسم مفتاح. الاختبار بيمنع رجوع أي رسالة إنجليزية للشاشة من غير نص.
describe('رسائل السيرفر الإنجليزية', () => {
  const nine: Array<[string, string]> = [
    ['unauthorized_login_required', 'login required'],
    ['not_found_generic', 'not found'],
    ['invalid_query_parameters', 'invalid query parameters'],
    ['source_type_changed', 'source type changed'],
    ['record_changed_reload', 'record changed since you loaded it; reload'],
  ];
  it.each(nine)('%s مطابق للنص الإنجليزي بالحرف وليه نص عربي', (key, match) => {
    const row = SERVER_MESSAGE_TEXT[key];
    expect(row?.match).toBe(match);
    expect(row?.text).toMatch(/[\u0600-\u06FF]/);
    expect(row?.text).not.toMatch(/[A-Za-z]/);
  });
  it('كل صف: نص السيرفر موجود، والنص العربي عربي ومفيهوش حروف إنجليزية', () => {
    for (const [key, row] of Object.entries(SERVER_MESSAGE_TEXT)) {
      expect(key).toMatch(/^[a-z][a-z0-9_]*$/);
      const matches = typeof row.match === 'string' ? [row.match] : row.match;
      expect(matches.length).toBeGreaterThan(0);
      for (const m of matches) { expect(m.trim()).toBe(m); expect(m).not.toMatch(/[\u0600-\u06FF]/); }
      expect(row.text).not.toMatch(/[A-Za-z]/);
    }
  });
  it('صف واحد بنص عربي واحد بيغطي رسالتين إنجليزيتين متطابقتين في المعنى', () => {
    const pairs: ReadonlyArray<readonly [string, string]> = [
      ['unknown or non-editable setting', 'unknown or non-editable config key'],
      ['invalid task query', 'invalid tasks query'],
    ];
    for (const [a, b] of pairs) {
      const ta = serverMessageText(a), tb = serverMessageText(b);
      expect(ta).toBeDefined();
      expect(tb).toBe(ta);
      const holders = Object.entries(SERVER_MESSAGE_TEXT).filter(([, r]) => {
        const ms = typeof r.match === 'string' ? [r.match] : r.match;
        return ms.includes(a) || ms.includes(b);
      });
      expect(holders).toHaveLength(1);
      expect(holders[0][1].match).toHaveLength(2);
    }
  });
  it('الرسالة المعروفة بتغلب نص الكود: login required على 401', () => {
    expect(errorTextDirect({ status: 401, code: 'unauthorized', businessText: 'login required' })).toBe(SERVER_MESSAGE_TEXT.unauthorized_login_required.text);
    expect(errorTextDirect({ status: 400, code: 'validation', businessText: 'invalid query parameters' })).toBe(SERVER_MESSAGE_TEXT.invalid_query_parameters.text);
    expect(errorTextDirect({ status: 409, code: 'conflict', businessText: 'record changed since you loaded it; reload' })).toBe(SERVER_MESSAGE_TEXT.record_changed_reload.text);
  });
  it('الكارت المدموج بقى سبب منظم بدل مطابقة بادئة إنجليزية (0104)', () => {
    // ٨ ديسمبر ٢٠٢٦: البادئة «family merged into <id>» اتشالت من طبقة السيرفر، والسبب بقى `family_merged`
    // ونصه العربي في القاموس الواحد. أي نص إنجليزي بالبادئة دي مبقاش له ترجمة هنا.
    expect(serverMessageText('family merged into 01M979PR3BM1M5XBMJ2Z0ZCESV')).toBeUndefined();
    expect(REASON_TEXT.family_merged).toContain('مدمجة في أسرة تانية');
  });
  it('رسالة إنجليزية مش في الجدول بترجع نص الكود مش النص الخام', () => {
    const text = errorTextDirect({ status: 500, code: 'internal', businessText: 'boom something failed' });
    expect(text).not.toContain('boom');
    expect(text).toContain('حصل خطأ مش متوقع');
  });
});

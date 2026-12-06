// مرحلة D — مسار واحد لرسالة الخطأ: كل رسالة بتظهر للموظف بتتولد من src/web/error-text.ts،
// عربية، سبب واحد + خطوة واحدة، ومن غير أي كود إنجليزي أو رسالة سيرفر خام.
import { expect, it } from 'vitest';
import { API_ERROR_CODES } from '../../contracts/api';
import { errorText, HttpError, readErrorText, RequestError } from '../api';
import { ERROR_CODE_TEXT, errorText as coreErrorText, FORBIDDEN_TEXT, READ_FAIL_TEXT, READ_OFFLINE_TEXT } from '../error-text';

const ARABIC = /[\u0600-\u06FF]/;
const ENGLISH_CODE = /[a-z_]{4,}/;

it('كل كود خطأ في العقد له نص عربي واحد، ومفيش كود إنجليزي بيظهر للموظف', () => {
  for (const code of API_ERROR_CODES) {
    const text = coreErrorText({ code });
    expect(text).toBe(ERROR_CODE_TEXT[code]);
    expect(text).toMatch(ARABIC);
    expect(text).not.toMatch(ENGLISH_CODE);
  }
  expect(ERROR_CODE_TEXT.forbidden).toBe(FORBIDDEN_TEXT);
});

it('رسالة السيرفر الخام مش بتوصل للشاشة — لا الإنجليزي ولا النص الطويل', () => {
  expect(coreErrorText({ code: 'validation', businessText: 'month must be YYYY-MM' })).toBe(ERROR_CODE_TEXT.validation);
  expect(coreErrorText({ code: 'conflict', businessText: 'ا'.repeat(400) })).toBe(ERROR_CODE_TEXT.conflict);
  expect(coreErrorText({ code: 'internal', businessText: '   ' })).toBe(ERROR_CODE_TEXT.internal);
  expect(coreErrorText({ code: 'validation', businessText: 'الشهر لازم يكون بصيغة سنة-شهر.' })).toBe('الشهر لازم يكون بصيغة سنة-شهر.');
});

it('الترتيب: نص الشاشة ← نص السيرفر العربي ← الرسالة العامة', () => {
  const facts = { code: 'conflict', businessText: 'السجل اتغيّر من حد تاني.', screenText: 'البيانات اتغيّرت، راجعها.' };
  expect(coreErrorText(facts)).toBe('البيانات اتغيّرت، راجعها.');
  expect(coreErrorText({ code: 'conflict', businessText: 'السجل اتغيّر من حد تاني.' })).toBe('السجل اتغيّر من حد تاني.');
  expect(coreErrorText({ code: 'conflict' })).toBe(ERROR_CODE_TEXT.conflict);
});

it('فشل الاتصال: رسالة كتابة ورسالة قراءة مختلفتين، والقراءة مفيش فيها «العملية مش مضمونة»', () => {
  expect(coreErrorText({ network: true })).toBe('حصلت مشكلة في الاتصال. جرّب تاني.');
  expect(coreErrorText({ network: true, read: true })).toBe(READ_OFFLINE_TEXT);
  expect(READ_OFFLINE_TEXT).not.toContain('مش مضمون');
});

it('فشل القراءة الداخلي ليه نصه الخاص، وأي كود غريب بيتعامل كخطأ داخلي', () => {
  expect(coreErrorText({ code: 'internal', read: true })).toBe(READ_FAIL_TEXT);
  expect(coreErrorText({ code: 'not_a_real_code' })).toBe(ERROR_CODE_TEXT.internal);
  expect(coreErrorText({})).toBe(ERROR_CODE_TEXT.internal);
});

it('الشاشات بتاخد نفس النص من api: HttpError وRequestError بيمروا على نفس المسار', () => {
  expect(errorText(new HttpError(409, 'conflict', undefined, 'نص تعارض الشاشة'))).toBe('نص تعارض الشاشة');
  expect(errorText(new HttpError(400, 'validation', undefined, undefined, 'الشهر لازم يكون بصيغة سنة-شهر.'))).toBe('الشهر لازم يكون بصيغة سنة-شهر.');
  expect(errorText(new HttpError(500, 'internal'))).toBe(ERROR_CODE_TEXT.internal);
  expect(errorText(new HttpError(403, 'forbidden'))).toBe(FORBIDDEN_TEXT);
  expect(errorText(new RequestError())).toBe('حصلت مشكلة في الاتصال. جرّب تاني.');
  expect(errorText(new Error('boom'))).toBe(ERROR_CODE_TEXT.internal);
  expect(readErrorText(new HttpError(500, 'internal'))).toBe(READ_FAIL_TEXT);
  expect(readErrorText(new RequestError())).toBe(READ_OFFLINE_TEXT);
  expect(new HttpError(500, 'internal').message).toBe(ERROR_CODE_TEXT.internal);
});

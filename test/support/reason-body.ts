// قرار أحمد 4 Dec 2026: عقد جسم الخطأ = { code, reason?, field?, message }، و`message` = نص السبب العربي من مصدر واحد
// (src/shared/reason-text.ts). التفصيل الإنجليزي اللي بيتبعت لـApiError بيتسجل في السجل (logRejected) ومبيظهرش للمستخدم.
import { expect } from 'vitest';
import { REASON_TEXT, REASON_TEXT_PARAM } from '../../src/shared/reason-text';

export function expectErrorBody(j: unknown, code: string, detail?: string, reason?: string) {
  const e = (j as { error: { code: string; message: string; reason?: string } }).error;
  expect(e.code).toBe(code);
  if (reason !== undefined) expect(e.reason).toBe(reason);
  if (e.reason !== undefined) {
    // الرسالة العربية المفصّلة اللي المسار بيبعتها (اسم الموظف/اسم المصدر) بقت هي اللي تظهر،
    // والقاموس العام بقى احتياطي للرسائل الإنجليزية الداخلية بس (app.ts، QA 5 ديسمبر).
    if (detail !== undefined && /[\u0600-\u06FF]/.test(detail)) expect(e.message).toBe(detail);
    else if (REASON_TEXT_PARAM[e.reason as keyof typeof REASON_TEXT_PARAM] !== undefined) {
      // أسباب بالمعاملات (سقف الخصم، فرق التوقيت): النص لازم يبقى النسخة اللي فيها القيم الحقيقية، مش النص العام.
      expect(e.message).not.toBe(REASON_TEXT[e.reason as keyof typeof REASON_TEXT]);
      expect(e.message).toMatch(/[\u0600-\u06FF]/);
    } else {
      expect(e.message).toBe(REASON_TEXT[e.reason as keyof typeof REASON_TEXT]);
      if (detail !== undefined) expect(e.message).not.toBe(detail);
    }
  } else if (detail !== undefined) {
    // 7 ديسمبر 2026 (قرار المالك: الخطوات الخمس): من غير `reason` الرسالة لسه لازم تبقى عربي —
    // رسالة سيرفر إنجليزية معروفة بتتحوّل من الجدول، وأي حاجة تانية بتقع على النص العام لكود الخطأ.
    // الإنجليزي الخام ممنوع يطلع للمستخدم، وده كان ٩٤٪ من الـApiError.
    // المسار ممكن يبعت نص عربي مفصّل (زي «مفيش متبقي على الفاتورة (المتبقي 0.00)») وده بيكسب على الجدول،
    // فالتأكيد الصح هو **العقد**: عربي دايمًا، ومش الرسالة الإنجليزية الخام. النص بالحرف بيتأكد في التستات
    // اللي بتخص المسار نفسه.
    if (/[\u0600-\u06FF]/.test(detail)) expect(e.message).toBe(detail);
    else {
      expect(e.message).toMatch(/[\u0600-\u06FF]/);
      expect(e.message).not.toBe(detail);
    }
  }
  return e;
}

/** التفصيل التقني القديم لازم يبقى في السجل مش على الشاشة: الجسم بيحمل نص السبب العربي، مش التفصيل الإنجليزي. */
export function expectTechnicalDetailHidden(j: unknown, detail: string) {
  const e = (j as { error: { message: string; reason?: string } }).error;
  expect(e.message).not.toBe(detail);
  if (e.reason !== undefined) expect(e.message).toBe(REASON_TEXT[e.reason as keyof typeof REASON_TEXT]);
  return e;
}

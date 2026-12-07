// نصوص الأسباب بالمعاملات (قرار أحمد ٧ ديسمبر ٢٠٢٦): الرسالة لازم تقول السقف الحقيقي، والنسخة العامة تفضل احتياطي.
import { describe, expect, it } from 'vitest';
import { REASON_TEXT, REASON_TEXT_PARAM, reasonText } from '../src/shared/reason-text';
import { enforceCap } from '../src/modules/billing/invoice-drafts';

describe('reason text with parameters', () => {
  it('discount_over_cap says the real cap, not a generic line', () => {
    const text = reasonText('discount_over_cap', { used: '14.48٪', cap: '10٪' });
    expect(text).toContain('14.48٪');
    expect(text).toContain('الحد المسموح 10٪');
    expect(text).not.toBe(REASON_TEXT.discount_over_cap);
  });

  it('falls back to the shared generic text when values are missing', () => {
    expect(reasonText('discount_over_cap')).toBe(REASON_TEXT.discount_over_cap);
    expect(reasonText('discount_over_cap', { cap: '10٪' })).toBe(REASON_TEXT.discount_over_cap);
  });

  it('every parameterized reason also has a plain string fallback', () => {
    for (const key of Object.keys(REASON_TEXT_PARAM)) expect(typeof REASON_TEXT[key as keyof typeof REASON_TEXT]).toBe('string');
  });

  it('enforceCap reports the discount actually used and the cap', () => {
    // ٧ ديسمبر ٢٠٢٦: كان الحساب مقلوب — كان بيقسم الصافي (١٤.٤٨٪) ويسميه «الخصم» وهو خصم ٨٥.٥٢٪.
    // التست اتصلّح على العقد الصح: النسبة اللي بتطلع هي الخصم ÷ إجمالي البنود.
    const err = (() => { try { enforceCap(8552, 10000, 1000); } catch (e) { return e as { message?: string; reasonCode?: string }; } })();
    expect(err?.reasonCode).toBe('discount_over_cap');
    expect(err?.message).toContain('85.52٪');
    expect(err?.message).toContain('الحد المسموح 10٪');
  });
});

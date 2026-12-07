// قرار أحمد 7 ديسمبر 2026: كل سبب في تواريخ الفاتورة ليه رسالته — تاريخ مش حقيقي، سنة قبل 2000، نهاية قبل البداية.
// قبل كده التلاتة كانوا بياخدوا رسالة واحدة («نهاية الفترة لازم تكون بعد البداية») حتى لما التواريخ مش متعاكسة.
import { describe, expect, it } from 'vitest';
import { dateProblem } from '../../modules/billing/ui/invoice/validation';

const ok = { from: '2026-12-01', to: '2027-01-01', due: '2027-01-10', issued: '2026-12-07' };

describe('رسائل تواريخ الفاتورة', () => {
  it('التواريخ الصح مفيش مشكلة', () => {
    expect(dateProblem(ok.from, ok.to, ok.due, ok.issued)).toBeNull();
  });

  it('تاريخ مش حقيقي: الرسالة بتقول إنه مش يوم موجود، مش إن الترتيب غلط', () => {
    const message = dateProblem('2026-02-31', ok.to, ok.due, ok.issued);
    expect(message).toContain('تواريخ حقيقية');
    expect(message).not.toContain('بعد البداية');
  });

  it('سنة 1900: الرسالة بتقول السنة والحد 01/01/2000، مش إن التاريخين متعاكسين', () => {
    const message = dateProblem('1900-01-01', '2026-12-01', ok.due, ok.issued);
    expect(message).toContain('01/01/2000');
    expect(message).not.toContain('بعد البداية');
  });

  it('نهاية قبل البداية: الرسالة بتقول الترتيب', () => {
    expect(dateProblem('2026-12-01', '2026-11-01', ok.due, ok.issued)).toContain('نهاية الفترة لازم تكون بعد البداية');
  });

  it('الحد نفسه 01/01/2000 مسموح', () => {
    expect(dateProblem('2000-01-01', '2000-02-01', '2000-01-10', '2000-01-01')).toBeNull();
  });
});

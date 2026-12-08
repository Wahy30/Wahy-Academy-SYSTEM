// قرار الأب 7 ديسمبر 2026: «الخصم على البند لازم يكمّل خصم الفاتورة، مش يتداخل معاه».
// الدالة المشتركة invoiceDiscountTotals هي المصدر الوحيد للحساب: الشاشة (preview) والسيرفر (normalizeDraft)
// بينادوها، فمستحيل يطلعوا رقمين مختلفين من نفس المدخلات. الاختبار بيثبت تلات حاجات:
// (أ) المعنى المكمّل — خصم الفاتورة بيتحسب على صافي البنود مش على الإجمالي الخام؛
// (ب) الواجهة والسيرفر بيدّوا نفس الأرقام سطر بسطر؛
// (ج) الرسالة فيها السبب الحقيقي والحد المسموح بالأرقام، مش جملة عامة.
import { describe, expect, it } from 'vitest';
import { discountProblemText, invoiceDiscountTotals } from '../src/shared/invoice-discount';
import { normalizeDraft } from '../src/modules/billing/invoice-drafts';
import { preview } from '../src/modules/billing/ui/invoice/validation';

const FID = '01M8Q7KTMH5RDCRTM0GV00QT8N', A = '01M93TFGQPKVE00A83HWGS4ENE', B = '01M93TFGQPKVE00A83HWGS4ENF';
const zero = { mode: 'amount' as const, value: 0 };
const line = (id: string, amount: number, discount: { mode: 'amount' | 'bps'; value: number } = zero) => ({ subscription_id: id, currency: 'USD' as const, amount, discount });
const body = (lines: ReturnType<typeof line>[], discount: { mode: 'amount' | 'bps'; value: number } = zero) => ({
  family_id: FID, period_start: '2026-11-01', period_end: '2026-11-30', due_date: '2026-12-10',
  invoice_date: '2026-11-30', currency: 'USD' as const, discount, lines,
});
const policy = (cap_bps: number) => ({ actor_role: 'owner' as const, cap_bps, standard_cap_bps: cap_bps });

describe('خصم البند وخصم الفاتورة بيكمّلوا بعض', () => {
  it('خصم الفاتورة بيتحسب على صافي البنود: بند 100.00 عليه خصم 20.00 وخصم فاتورة 10٪ ← خصم الفاتورة 8.00 مش 10.00', () => {
    const r = invoiceDiscountTotals([{ amount: 10000, discount: { mode: 'amount', value: 2000 } }], { mode: 'bps', value: 1000 }, 10000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.totals).toMatchObject({ subtotal: 10000, line_total: 2000, net: 8000, invoice_discount: 800, discount_total: 2800, total: 7200 });
    expect(r.totals.lines[0]).toEqual({ line_discount: 2000, invoice_discount: 800 });
  });

  it('خصم الفاتورة بيتوزّع على المتاح في كل بند (قيمته ناقص خصمه) ومبيتعداش صافي البنود', () => {
    const r = invoiceDiscountTotals(
      [{ amount: 5000, discount: { mode: 'amount', value: 4000 } }, { amount: 5000, discount: zero }],
      { mode: 'amount', value: 3000 }, 10000,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // البند الأول فاضل فيه 10.00 بس، فبياخد 10.00 من الـ30.00 والباقي 20.00 بيروح للبند التاني.
    expect(r.totals.lines).toEqual([{ line_discount: 4000, invoice_discount: 1000 }, { line_discount: 0, invoice_discount: 2000 }]);
    const sum = r.totals.lines.reduce((n, l) => n + l.invoice_discount, 0);
    expect(sum).toBe(r.totals.invoice_discount);
    for (const [i, l] of r.totals.lines.entries()) expect(l.line_discount + l.invoice_discount).toBeLessThanOrEqual([5000, 5000][i]!);
  });

  it('خصم بند أكبر من قيمته ← رسالة بالرقمين وبخطوة الإصلاح', () => {
    const r = invoiceDiscountTotals([{ amount: 100, discount: { mode: 'amount', value: 101 } }], zero, 10000);
    expect(r).toMatchObject({ ok: false, error: 'line_discount_over_amount' });
    if (r.ok) return;
    const text = discountProblemText(r);
    expect(text).toContain('1.01');
    expect(text).toContain('1.00');
    expect(text).toContain('أقل');
  });


  it('نسبة بند أكبر من ١٠٠٪: الرسالة بتقول اسم البند والنسبة والحد (عيب قياس 7 ديسمبر)', () => {
    const r = invoiceDiscountTotals([{ amount: 20000, discount: { mode: 'bps', value: 15000 }, label: 'طالب تجريبي أول' }], zero, 10000);
    expect(r).toMatchObject({ ok: false, error: 'line_discount_over_percent' });
    if (r.ok) return;
    const text = discountProblemText(r);
    expect(text).toContain('طالب تجريبي أول');
    expect(text).toContain('150٪');
    expect(text).toContain('100٪');
    expect(text).not.toContain('راجع مبالغ البنود');
  });

  it('رسالة مبلغ خصم البند بتسمّي البند نفسه (فاتورة فيها عشر بنود)', () => {
    const r = invoiceDiscountTotals([{ amount: 20000, discount: { mode: 'amount', value: 25000 }, label: 'طالب تجريبي تاني' }], zero, 10000);
    expect(r).toMatchObject({ ok: false, error: 'line_discount_over_amount' });
    if (r.ok) return;
    const text = discountProblemText(r);
    expect(text).toContain('طالب تجريبي تاني');
    expect(text).toContain('250.00');
    expect(text).toContain('200.00');
  });
  it('خصم فاتورة أكبر من صافي البنود ← الرسالة تقول الصافي الحقيقي مش الإجمالي', () => {
    const r = invoiceDiscountTotals([{ amount: 10000, discount: { mode: 'amount', value: 6000 } }], { mode: 'amount', value: 5000 }, 10000);
    expect(r).toMatchObject({ ok: false, error: 'invoice_discount_over_net' });
    if (r.ok) return;
    const text = discountProblemText(r);
    expect(text).toContain('50.00');
    expect(text).toContain('40.00');
  });

  it('رسالة السقف بتعرض نسبة الخصم الفعلية مش الصافي (كانت مقلوبة: 85.52٪ خصم كانت بتطلع 14.48٪)', () => {
    const r = invoiceDiscountTotals([{ amount: 10000, discount: zero }], { mode: 'amount', value: 8552 }, 1000);
    expect(r).toMatchObject({ ok: false, error: 'over_cap' });
    if (r.ok) return;
    const text = discountProblemText(r);
    expect(text).toContain('85.52٪');
    expect(text).toContain('10٪');
    expect(text).not.toContain('14.48٪');
  });
});

describe('الواجهة والسيرفر: نفس الأرقام من نفس المدخلات', () => {
  const cases: { name: string; input: ReturnType<typeof body>; cap: number }[] = [
    { name: 'بندين وخصم فاتورة نسبة', input: body([line(A, 10000, { mode: 'amount', value: 2000 }), line(B, 5500)], { mode: 'bps', value: 750 }), cap: 5000 },
    { name: 'تقريب نص لفوق على بند واحد', input: body([line(A, 110, { mode: 'bps', value: 500 })], { mode: 'bps', value: 250 }), cap: 10000 },
    { name: 'من غير أي خصم', input: body([line(A, 30000), line(B, 20000)]), cap: 10000 },
    { name: 'خصم فاتورة مبلغ ثابت أكبر من صافي البنود', input: body([line(A, 5000, { mode: 'amount', value: 1000 })], { mode: 'amount', value: 5000 }), cap: 10000 },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const ui = preview(c.input, policy(c.cap));
      let server: unknown = {};
      try { server = normalizeDraft(c.input, c.cap, '2026-12-05'); } catch (e) { server = e as { message?: string }; }
      if (!ui.ok) {
        expect((server as { message?: string }).message).toBe(ui.message);
        return;
      }
      expect(server as Record<string, unknown>).toMatchObject({
        subtotal: ui.facts.subtotal, invoice_discount: ui.facts.invoice_discount,
        discount_total: ui.facts.discount_total, total: ui.facts.total,
      });
      expect((server as { lines: unknown }).lines).toEqual(ui.facts.lines.map(l => ({
        subscription_id: l.subscription_id, currency: l.currency, amount: l.amount,
        discount_mode: l.discount_mode, discount_value: l.discount_value,
        line_discount: l.line_discount, invoice_discount: l.invoice_discount,
      })));
    });
  }
});

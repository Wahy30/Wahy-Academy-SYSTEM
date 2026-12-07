// قرار المنسق 7 ديسمبر 2026: حالة المستند منفصلة عن حالة التسوية، والتسوية بتتشتق من الفلوس والمخصوم.
import { describe, expect, it } from 'vitest';
import { invoiceState, mirrorInvoiceStatus } from '../src/modules/billing/invoice-state';

const st = (total: number, paid: number, credited: number, extra: { void?: boolean; draft?: boolean } = {}) =>
  invoiceState({ total, paid, credited, void: extra.void ?? false, ...(extra.draft ? { draft: true } : {}) });

describe('invoiceState — حالة المستند وحالة التسوية', () => {
  it('1) مفيش دفع ولا خصم → unsettled و«غير مسددة»، والمدفوع صفر', () => {
    expect(st(10000, 0, 0)).toMatchObject({ document: 'issued', settlement: 'unsettled', paidAmount: 0, creditedAmount: 0, remaining: 10000 });
  });

  it('2) دفعة جزئية → partially_settled، والمدفوع هو الفلوس بس', () => {
    expect(st(10000, 4000, 0)).toMatchObject({ settlement: 'partially_settled', paidAmount: 4000, remaining: 6000 });
  });

  it('2) إشعار جزئي من غير فلوس → partially_settled والمدفوع صفر', () => {
    expect(st(10000, 0, 2000)).toMatchObject({ settlement: 'partially_settled', paidAmount: 0, creditedAmount: 2000, remaining: 8000 });
  });

  it('3) مدفوعة بالكامل → settled_in_full', () => {
    expect(st(10000, 10000, 0)).toMatchObject({ settlement: 'settled_in_full', paidAmount: 10000, remaining: 0 });
  });

  it('4) INV/2026/00232: إشعار دائن قفل الفاتورة → settled_by_credit ومدفوع صفر', () => {
    expect(st(856, 0, 856)).toMatchObject({ settlement: 'settled_by_credit', paidAmount: 0, creditedAmount: 856, remaining: 0 });
  });

  it('5) INV/2026/00236: دفعة ٣٥ + إشعار قافل → mixed_settlement والمدفوع ٣٥', () => {
    expect(st(856, 35, 821)).toMatchObject({ settlement: 'mixed_settlement', paidAmount: 35, remaining: 0 });
  });

  // الحالة السادسة (إجمالي صفر) اتشالت بقرار اللجنة 7 ديسمبر 2026: `invoices.total` عليها CHECK أكبر من صفر.

  // قرار اللجنة 7 ديسمبر 2026: عكس الدفعة لازم يقرا الإشعارات كمان. 100 = 35 دفعة + 65 إشعار،
  // بعد عكس الدفعة الحالة «مسوّاة جزئيًا» بمتبقي 35 — مش «غير مسددة»، لأن الإشعار لسه مغطي 65.
  it('عكس دفعة على فاتورة مغطاة جزئيًا بإشعار → partially_settled بمتبقي 35، مش unsettled', () => {
    const before = st(10000, 3500, 6500);
    expect(before).toMatchObject({ settlement: 'partially_settled', remaining: 0 });
    const after = st(10000, 0, 6500);
    expect(after).toMatchObject({ settlement: 'partially_settled', paidAmount: 0, remaining: 3500 });
    expect(mirrorInvoiceStatus(after, 6500)).toBe('partial');
  });
  it('مدفوعة بالكامل وبعدين إشعار جزئي → تفضل settled_in_full (الفلوس كفّت، والإشعار بقى رصيد)', () => {
    expect(st(10000, 10000, 2000)).toMatchObject({ settlement: 'settled_in_full', paidAmount: 10000, remaining: -2000 });
  });

  it('مسودة وملغاة: مستند بس، ومفيش حالة تسوية', () => {
    expect(st(10000, 0, 0, { draft: true })).toMatchObject({ document: 'draft', settlement: null });
    expect(st(10000, 10000, 0, { void: true })).toMatchObject({ document: 'void', settlement: null });
  });
});

describe('mirrorInvoiceStatus — العمود المخزّن للتوافق', () => {
  const m = (total: number, paid: number, credited: number, allocated: number) => mirrorInvoiceStatus(st(total, paid, credited), allocated);
  it('مفيش حاجة → open', () => { expect(m(10000, 0, 0, 0)).toBe('open'); });
  it('دفعة جزئية → partial', () => { expect(m(10000, 4000, 0, 4000)).toBe('partial'); });
  it('إشعار جزئي على فاتورة مش مدفوعة → partial (نفس سلوك العمود القديم)', () => { expect(m(10000, 0, 2000, 2000)).toBe('partial'); });
  it('مدفوعة كاملة → paid', () => { expect(m(10000, 10000, 0, 10000)).toBe('paid'); });
  it('مقفولة بإشعار → paid في العمود (معناها «مفيش متبقي»)، والعرض بيقول مسوّاة بإشعار', () => { expect(m(10000, 0, 10000, 10000)).toBe('paid'); });
  it('ملغاة → void', () => { expect(mirrorInvoiceStatus(st(10000, 0, 0, { void: true }), 0)).toBe('void'); });
});

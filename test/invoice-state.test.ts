// قرار المنسق 7 ديسمبر 2026: حالة الفاتورة بتتشتق من (إجمالي، مدفوع، مخصوم) — الأرقام الحقيقية مش عمود مخزّن.
import { describe, expect, it } from 'vitest';
import { invoiceState } from '../src/modules/billing/invoice-state';

describe('invoiceState — الحالة المشتقة من الأرقام', () => {
  it('فاتورة لسه مفيش عليها حاجة → غير مسددة، مش مقفولة بإشعار', () => {
    expect(invoiceState({ total: 10000, paid: 0, credited: 0, void: false })).toEqual({ status: 'open', closedByCredit: false });
  });

  it('دفعة ناقصة → مسددة جزئيًا', () => {
    expect(invoiceState({ total: 10000, paid: 4000, credited: 0, void: false })).toEqual({ status: 'partial', closedByCredit: false });
  });

  it('دفعة كاملة → مسددة', () => {
    expect(invoiceState({ total: 10000, paid: 10000, credited: 0, void: false })).toEqual({ status: 'paid', closedByCredit: false });
  });

  it('إشعار دائن قفل الفاتورة من غير أي دفعة → مفتوحة في العمود، ومقفولة بإشعار (INV/2026/00232)', () => {
    expect(invoiceState({ total: 10000, paid: 0, credited: 10000, void: false })).toEqual({ status: 'open', closedByCredit: true });
  });

  it('دفعة + إشعار كفّوا سوا → جزئية في العمود، ومقفولة بإشعار (INV/2026/00236)', () => {
    expect(invoiceState({ total: 10000, paid: 4000, credited: 6000, void: false })).toEqual({ status: 'partial', closedByCredit: true });
  });

  it('إشعار جزئي لسه ما قفلش → الحالة من الفلوس بس، ومش مقفولة', () => {
    expect(invoiceState({ total: 10000, paid: 4000, credited: 2000, void: false })).toEqual({ status: 'partial', closedByCredit: false });
    expect(invoiceState({ total: 10000, paid: 0, credited: 2000, void: false })).toEqual({ status: 'open', closedByCredit: false });
  });

  it('مدفوعة كاملة وبعدين إشعار جزئي → تفضل مسددة (الفلوس كفّت، والإشعار بقى رصيد)', () => {
    expect(invoiceState({ total: 10000, paid: 10000, credited: 2000, void: false })).toEqual({ status: 'paid', closedByCredit: false });
  });

  it('داتا قديمة: مخصوم أكتر من المتبقي → مقفولة مش دين مفتوح', () => {
    expect(invoiceState({ total: 10000, paid: 0, credited: 12000, void: false })).toEqual({ status: 'open', closedByCredit: true });
  });

  it('ملغاة تغلب أي رقم', () => {
    expect(invoiceState({ total: 10000, paid: 10000, credited: 0, void: true })).toEqual({ status: 'void', closedByCredit: false });
  });
});

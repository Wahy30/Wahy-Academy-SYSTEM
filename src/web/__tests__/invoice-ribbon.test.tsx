// شريط الحالة المايل: النص واللون من التصنيف المشتق، والمسودة واللي مالهاش مصدر مبيطلعش ليهم شريط.
import { describe, expect, it } from 'vitest';
import { invoiceRibbon } from '../../modules/billing/ui/invoice/invoice-ribbon';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { StateRibbon } from '../ribbon/StateRibbon';

describe('invoiceRibbon', () => {
  it('المسودة مالهاش شريط', () => {
    expect(invoiceRibbon('draft', null)).toBeNull();
  });
  it('الملغاة: «ملغاة»', () => {
    expect(invoiceRibbon('void', null)).toEqual({ text: 'ملغاة', tone: 'void' });
  });
  it('مدفوعة بالكامل: نص المصدر الواحد «مسددة بالكامل»', () => {
    expect(invoiceRibbon('issued', 'settled_in_full')).toEqual({ text: 'مسددة بالكامل', tone: 'paid' });
  });
  it('سداد جزئي بلا تغطية', () => {
    expect(invoiceRibbon('issued', 'partially_settled')).toEqual({ text: 'مسوّاة جزئيًا', tone: 'partial' });
  });
  it('سداد جزئي بإشعار دائن', () => {
    expect(invoiceRibbon('issued', 'partially_settled', { note: true })).toEqual({ text: 'مسوّاة جزئيًا بإشعار دائن', tone: 'partial' });
  });
  it('مسوّاة بإشعار دائن', () => {
    expect(invoiceRibbon('issued', 'settled_by_credit')).toEqual({ text: 'مسوّاة بإشعار دائن', tone: 'credit' });
  });
  it('غير مسددة ومختلطة: مفيش شريط (مالهاش مصدر في قايمة المالك)', () => {
    expect(invoiceRibbon('issued', 'unsettled')).toBeNull();
    expect(invoiceRibbon('issued', 'mixed_settlement')).toBeNull();
  });
  it('صادرة من غير تصنيف: مفيش شريط', () => {
    expect(invoiceRibbon('issued', null)).toBeNull();
  });

  // قرار المالك 7 ديسمبر 2026: ستة نصوص بس. أي مستند مش «صادرة» ومش «ملغاة» مايجيبش شريط،
  // ومفيش نص مخترع زي «مسودة بالكامل» (شكوى المنسق على INV/2026/00234).
  it('مستند مش صادرة ومش ملغاة (مسودة/مستبدلة/حقل ناقص): صفر شريط حتى لو التسوية كاملة', () => {
    expect(invoiceRibbon('draft', 'settled_in_full')).toBeNull();
    expect(invoiceRibbon('superseded', 'settled_in_full')).toBeNull();
    expect(invoiceRibbon(undefined, 'settled_in_full')).toBeNull();
    expect(invoiceRibbon(null, 'partially_settled')).toBeNull();
  });

  it('حجم خط الشريط بيتغيّر بطول النص زي أودو، ومفيش transform-origin من عندنا', async () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(<StateRibbon text="مسوّاة جزئيًا بإشعار دائن" tone="partial" />); });
    expect(host.querySelector('.state-ribbon')!.className).toContain('state-ribbon--sm');
    await act(async () => { root.render(<StateRibbon text="مسددة بالكامل" tone="paid" />); });
    expect(host.querySelector('.state-ribbon')!.className).toContain('state-ribbon--md');
    await act(async () => { root.render(<StateRibbon text="ملغاة" tone="void" />); });
    expect(host.querySelector('.state-ribbon')!.className).toContain('state-ribbon--lg');
    expect(host.querySelector('.state-ribbon')!.getAttribute('aria-label')).toBe('حالة الدفع: ملغاة');
    await act(async () => { root.unmount(); }); host.remove();
  });
});

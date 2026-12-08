// محرك الفروق المشترك: قبل/بعد من سجل المراجعة -> سطور «من X إلى Y» اللي الساتر بيرسمها.
// بيانات وهمية، مفيش قاعدة بيانات.
import { describe, expect, it } from 'vitest';
import { CREATE_DIFF_LIMIT, DIFF_LIMIT, diffMeta, reasonMeta } from '../src/shared/audit-diff';
import { fieldLabel, formatAuditValue, moneyText } from '../src/shared/audit-fields';

describe('diffMeta', () => {
  it('بيعرض الحقول اللي اتغيرت بس، بالقيمة القديمة والجديدة', () => {
    expect(diffMeta('families', { next_step: 'اتصل', priority: 'low' }, { next_step: 'اتصل بيهم بكرة', priority: 'low' })).toEqual([
      { field: 'next_step', label: 'الخطوة الجاية', from: 'اتصل', to: 'اتصل بيهم بكرة' },
    ]);
  });

  it('المبلغ بيتعرض بعملته من نفس الصف، والحالة بالعربي، والنعم/لا بدل 0/1', () => {
    const meta = diffMeta('invoices', { total: 1900, status: 'open', contact_opt_out: 0 }, { total: 2000, status: 'paid', contact_opt_out: 1, currency: 'USD' });
    expect(meta).toEqual(expect.arrayContaining([
      { field: 'total', label: 'الإجمالي', from: '19.00 USD', to: '20.00 USD' },
      { field: 'status', label: 'الحالة', from: 'صادرة', to: 'مسددة' },
    ]));
  });

  it('الحقل الجديد بيجي بقيمته بس، والمتشال بيتعرض —', () => {
    const meta = diffMeta('families', { next_step: 'قديمة' }, { notes: 'ملاحظة جديدة' });
    expect(meta).toEqual(expect.arrayContaining([
      { field: 'next_step', label: 'الخطوة الجاية', from: 'قديمة', to: null },
      { field: 'notes', label: 'ملاحظات', from: null, to: 'ملاحظة جديدة' },
    ]));
  });

  it('المفاتيح التقنية والقيم المخفية مش بتتعرض', () => {
    const meta = diffMeta('families', { updated_at: '2026-12-01T00:00:00.000Z', name: 'قديم', email: 'a@b.c' }, { updated_at: '2026-12-02T00:00:00.000Z', name: 'جديد', email: '[REDACTED]', requestId: 'x' });
    expect(meta.map(m => m.field)).toEqual(['name']);
  });

  it('صف الإنشاء ملخصه أقصر من صف التعديل', () => {
    const after = Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['f' + i, i]));
    expect(diffMeta('invoices', null, after)).toHaveLength(DIFF_LIMIT);
    expect(diffMeta('invoices', null, after, CREATE_DIFF_LIMIT)).toHaveLength(CREATE_DIFF_LIMIT);
  });

  it('قيمة مش كائن أو صف فاضي = مفيش فروق', () => {
    expect(diffMeta('families', null, null)).toEqual([]);
    expect(diffMeta('families', 'x', 'y')).toEqual([]);
  });
});

describe('formatAuditValue', () => {
  it('التواريخ: يوم للتواريخ ووقت للحظات، والقيمة الغريبة بتفضل زي ما هي', () => {
    expect(formatAuditValue('invoices', 'due_date', '2026-12-31')).toMatch(/٢٠٢٦|2026/);
    expect(formatAuditValue('families', 'next_step_at', '2026-12-31T10:30:00.000Z')).toBeTruthy();
    expect(formatAuditValue('families', 'name', 'أحمد')).toBe('أحمد');
  });

  it('المبلغ من غير عملة بيرجع المبلغ من غير لاحقة عملة، ومش وحدات صغرى ومش عملة مخترعة', () => {
    expect(formatAuditValue('invoices', 'total', 1900)).toBe('19.00 (عملة غير مسجلة)');
    expect(formatAuditValue('invoices', 'total', 1900, { currency: 'EGP' })).toBe('19.00 EGP');
    expect(moneyText(1900, 'USD')).toBe('19.00 USD');
  });

  it('كل حقل بيتعرض ليه اسم عربي، والحقل الغريب بيرجع اسمه بدل ما يختفي', () => {
    expect(fieldLabel('status')).toBe('الحالة');
    expect(fieldLabel('unknown_column')).toBe('unknown_column');
  });
});

describe('reasonMeta', () => {
  it('السبب المقروء بيظهر، والفاضي والمخفي لأ', () => {
    expect(reasonMeta('إدخال خاطئ')).toEqual({ field: 'reason', label: 'السبب', from: null, to: 'إدخال خاطئ' });
    expect(reasonMeta('  ')).toBeNull();
    expect(reasonMeta('[REDACTED]')).toBeNull();
    expect(reasonMeta(null)).toBeNull();
  });
});

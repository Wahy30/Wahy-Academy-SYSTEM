import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { formatDate, formatBusinessDate } from '../format';
import { join } from 'node:path';

// ٩ ديسمبر ٢٠٢٦: «غير محدد» مكانش بيفرّق بين «لسه بيتحمّل» و«فاضي» و«لسه ما اتكتبش».
// القاعدة: لسه بيتحمّل ← مفيش نص. فورم لسه ما اتكتبش ← مفيش نص.
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('نصوص الغياب في الشاشات', () => {
  it('تقرير التقدم مش بيعرض قيمة قبل ما البيانات توصل', () => {
    const src = read('src/modules/subscriptions/ui/ProgressReportPage.tsx');
    expect(src).not.toContain("'غير محدد'");
    expect(src).not.toContain("|| 'غير محدد'");
  });
  it('خانة المبلغ في فورم الدفع فاضية لحد ما يتكتب رقم', () => {
    const src = read('src/modules/billing/ui/PaymentForm.tsx');
    expect(src).not.toContain('>غير محدد<');
  });
});

describe('الافتراضي في دوال التاريخ', () => {
  it('التاريخ الفاضي بيرجع فاضي مش كلمة', () => {
    expect(formatDate(undefined)).toBe('');
    expect(formatDate(null)).toBe('');
    expect(formatBusinessDate(undefined)).toBe('');
  });
  it('اللي عايز كلمة بيبعتها بنفسه', () => {
    expect(formatDate(undefined, 'مش محدد')).toBe('مش محدد');
    expect(formatBusinessDate(null, 'مش محدد')).toBe('مش محدد');
  });
});

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describeEvent, type AuditEvent } from '../../modules/billing/ui/LedgerAudit';

// ٩ ديسمبر ٢٠٢٦: وصف الحدث كان بيقارن نص العرض «مش محدد» كأنه منطق.
// التست ده بيحمي الحاجتين: إن المقارنة بقت على القيمة، وإن نص العرض مبقاش جزء من الشرط.
const source = readFileSync(join(process.cwd(), 'src/modules/billing/ui/LedgerAudit.tsx'), 'utf8');

const event = (patch: Partial<AuditEvent>): AuditEvent => ({
  id: 'e1', at: '2026-12-09T10:00:00Z', actor: 'user:1', actor_name: 'منى', entity: 'financial_source_types',
  action: 'update', source_code: 'cash', account_code: null, before: null, after: null, ...patch,
});

describe('سجل المراجعة — الحالة الناقصة', () => {
  it('مفيش مقارنة بنص عربي في الشاشة', () => {
    expect(source.match(/(?:!==|===)\s*'[^']*[\u0600-\u06FF][^']*'/g) ?? []).toEqual([]);
  });
  it('الاتنين موجودين: الجملة بتقول من وإلى', () => {
    const text = describeEvent(event({ before: { active: 0 }, after: { active: 1 } }));
    expect(text).toContain('الحالة اتغيّرت من مقفول إلى نشط.');
    expect(text).not.toContain('مش محدد');
  });
  it('السابقة ناقصة: بتقول إن السابقة مش متاحة مش إنها قيمة', () => {
    const text = describeEvent(event({ before: null, after: { active: 1 } }));
    expect(text).toContain('الحالة بعد التغيير: نشط.');
    expect(text).toContain('الحالة السابقة مش متاحة.');
  });
  it('الاتنين ناقصين: مفيش تفاصيل حالة', () => {
    const text = describeEvent(event({ before: null, after: null }));
    expect(text).toContain('تفاصيل الحالة مش متاحة.');
  });
  it('نفس المنطق على الحسابات', () => {
    const both = describeEvent(event({ entity: 'ledger_accounts', action: 'update', before: { active: 1, label: 'الخزنة' }, after: { active: 0, label: 'الخزنة' } }));
    expect(both).toContain('الحالة اتغيّرت من نشط إلى مش نشط.');
    const missing = describeEvent(event({ entity: 'ledger_accounts', action: 'update', before: { label: 'الخزنة' }, after: { active: 0, label: 'الخزنة' } }));
    expect(missing).not.toContain('اتغيّرت من');
  });
});

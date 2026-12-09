// ٩ ديسمبر ٢٠٢٦ (ميوس): على البناء القديم اتنين من الـ٢٠ مصدر طلعوا «مصدر مش معروف» —
// staff_payroll_accrual و staff_payroll_payment مكانوش في SOURCE_LABELS. القاعدة مش «ضيف الاتنين دول»:
// **كل كود مصدر بيتزرع في الـmigrations لازم يكون له اسم عربي**. التست بيقرا الـmigrations نفسها عشان يفشل
// أول ما حد يزرع مصدر جديد وينسى اسمه.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SOURCE_LABELS } from '../FinanceSettings';

const dir = join(process.cwd(), 'migrations');
const seeded = (): string[] => {
  const codes = new Set<string>();
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql'))) {
    const sql = readFileSync(join(dir, f), 'utf8');
    for (const m of sql.matchAll(/INSERT\s+INTO\s+financial_source_types[\s\S]*?;/gi)) {
      for (const t of m[0].matchAll(/\('fs_[a-z0-9_]+'\s*,\s*'([a-z0-9_]+)'/g)) codes.add(t[1]!);
    }
  }
  return [...codes].sort();
};

describe('ledger source labels', () => {
  it('every source code seeded by a migration has an Arabic label', () => {
    const codes = seeded();
    expect(codes.length).toBeGreaterThanOrEqual(20);
    const missing = codes.filter((c) => !SOURCE_LABELS[c]);
    expect(missing).toEqual([]);
    for (const c of codes) expect(SOURCE_LABELS[c]!.trim().length).toBeGreaterThan(0);
    // الاسم الإنجليزي/الكود ممنوع يظهر للموظف — الحقل الافتراضي في الشاشة «مصدر مش معروف».
    expect(Object.values(SOURCE_LABELS).some((v) => /^[a-z_]+$/.test(v))).toBe(false);
  });
});

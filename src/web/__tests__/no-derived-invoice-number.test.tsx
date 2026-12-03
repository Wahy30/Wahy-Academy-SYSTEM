// رِلي المنسق 8:02 م: ممنوع أي رقم فاتورة مشتق من معرف في أي مصدر — واجهة أو سيرفر.
// الرقم يتخزن وقت الإصدار (تسلسلي فريد) أو يورث من السلسلة، والشاشة تقرأ العمود بس. («—» للغائب، مش رقم مخترع.)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) ? [p] : []; });
describe('no id-derived invoice number', () => {
  it('no source file builds an invoice number from an id slice', () => {
    const bad: string[] = [];
    for (const f of walk(join(__dirname, '..', '..', '..', 'src'))) {
      if (f.includes('__tests__')) continue;
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => { if (/'INV-'\s*\+\s*[^\n]*\.slice\(/.test(line) || (/['"]…['"]\s*\+\s*[^\n]*\.slice\(/.test(line) && /invoice|reference|فاتورة/i.test(line))) bad.push(f.replace(/^.*\//, '') + ':' + (i + 1)); });
    }
    expect(bad).toEqual([]);
  });
  it('overdue screen (Corrections.tsx) shows the stored reference only, never an id slice', () => {
    // رِلي المنسق 8:19 م: شاشة المتأخرات بالاسم — ممنوع «…آخر 6 من المعرف» أو أي اقتطاع لمرجع/معرف فاتورة.
    const src = readFileSync(join(__dirname, '..', '..', 'modules', 'billing', 'ui', 'Corrections.tsx'), 'utf8');
    const bad: string[] = [];
    src.split('\n').forEach((line, i) => { if (/\.slice\(-/.test(line) && /reference|invoice_id|\.id\b/.test(line)) bad.push('Corrections.tsx:' + (i + 1)); });
    expect(bad).toEqual([]);
  });
});

// م214: ملخص المتأخرات من تجميع السيرفر على المجموعة كلها، مش من الصفوف المعروضة (القايمة مقطوعة عند ٢٠٠).
import { describe, expect, it } from 'vitest';
import { overdueSummary, type Overdue, type OverdueList } from '../../modules/billing/ui/overdue-client';

const row = (n: number): Overdue => ({ id: 'I' + n, family_id: 'F', due_date: '2026-01-01', total: 500, allocated: 0, balance: 500, marked: false, currency: 'EGP' });
const rows = Array.from({ length: 200 }, (_, i) => row(i));
describe('overdueSummary', () => {
  it('uses the server aggregate when the list is truncated (more rows than one page)', () => {
    const list: OverdueList = { currency: 'EGP', grace_days: 7, cutoff: '2026-01-01', invoices: rows, summary: { count: 305, balance: 152500, truncated: true } };
    expect(overdueSummary(list)).toEqual({ currency: 'EGP', count: 305, balance: 152500, truncated: true });
  });
  it('falls back to the rows when no aggregate is sent, and a bad aggregate balance becomes unavailable', () => {
    expect(overdueSummary({ currency: 'EGP', grace_days: 7, cutoff: 'x', invoices: rows.slice(0, 3) })).toEqual({ currency: 'EGP', count: 3, balance: 1500 });
    expect(overdueSummary({ currency: 'EGP', grace_days: 7, cutoff: 'x', invoices: [], summary: { count: 2, balance: null, truncated: false } }).balance).toBeNull();
  });
});

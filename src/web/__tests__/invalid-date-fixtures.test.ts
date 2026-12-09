// قرار أحمد ٩ ديسمبر ٢٠٢٦: القيمة الموجودة ومش تاريخ صحيح بتتعرض «تاريخ غير صحيح»، مش فاضية.
// وطلب حارس: عدّاد بعدد المرات اللي الحالة دي بتحصل في الـfixtures، ولو مش صفر يبان كعيب داتا.
// التيست ده بيمشي على تواريخ الـfixtures نفسها، مش على شكل الدالة.
import { describe, expect, it } from 'vitest';

const files = import.meta.glob(['../../**/__tests__/**/*.ts', '../../**/__tests__/**/*.tsx', '../../**/*.fixtures.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

// الحالات دي مقصودة: تستات بتتحقق إن الفورم بيرفض تاريخ مستحيل. أي حالة جديدة غيرهم = عيب داتا.
const DELIBERATE = new Set([
  'expense-fields.test.tsx:2026-02-31',
  'adapter.test.tsx:2026-02-30',
  'subscriptions.booking-survivors.test.tsx:9999-99-99',
  'subscriptions.booking-survivors.test.tsx:2026-13-45',
  'subscriptions.booking.test.tsx:2026-02-30',
  'subscriptions.conflicts.test.tsx:2026-12-32',
  'subscriptions.guards.test.tsx:2026-13-01',
  'subscriptions.guards.test.tsx:2026-11-00',
  'subscriptions.lifecycle-survivors.test.tsx:2026-13-45',
  'subscriptions.lifecycle-survivors.test.tsx:2027-02-30',
  'subscriptions.lifecycle-survivors.test.tsx:2026-12-32',
  'subscriptions.lifecycle.test.tsx:9999-99-99',
  'trials.booking.test.tsx:2026-02-30',
  'trials.booking.test.tsx:2026-11-31T12:00:00.000Z',
  'trials.guards.test.tsx:2026-11-00',
  'trials.guards.test.tsx:2026-13-01',
  'api.errors.test.tsx:2027-02-30',
  'invoice-date-messages.test.ts:2026-02-31',
  'issue-invoice.test.tsx:2026-02-30',
  'issue-invoice.test.tsx:2026-13-01',
  'reports.test.tsx:2026-02-30',
  'shared-date-field.test.tsx:2026-02-29',
]);

const realDay = (value: string): boolean => {
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

describe('تواريخ الـfixtures', () => {
  it('مفيش تاريخ مكسور في أي fixture، والعدّاد بيطلع في التقرير', () => {
    const broken: string[] = [];
    let checked = 0;
    for (const [path, src] of Object.entries(files)) {
      for (const m of src.matchAll(/'(\d{4})-(\d{2})-(\d{2})(T[\d:.Z+-]*)?'/g)) {
        checked += 1;
        const day = `${m[1]}-${m[2]}-${m[3]}`;
        const name = path.split('/').pop()! + ':' + m[0].slice(1, -1);
        const valid = realDay(day) && (!m[4] || Number.isFinite(Date.parse(m[0].slice(1, -1))));
        if (!valid && !DELIBERATE.has(name)) broken.push(`${path} → ${m[0].slice(1, -1)}`);
      }
    }
    // العدّاد مقصود يطلع في الفشل. لو الرقم مش صفر، دي مشكلتين: عيب داتا في الـfixture، والتيست اللي بيعتمد عليها.
    expect({ checkedDates: checked, brokenCount: broken.length, broken }).toEqual({ checkedDates: checked, brokenCount: 0, broken: [] });
    expect(DELIBERATE.size).toBe(22);
    expect(checked).toBeGreaterThan(100);
  });
});

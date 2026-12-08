import { describe, expect, it } from 'vitest';
import { cairoDay, formatDate } from '../format';
// دليل الـQA على PAY/2026/00104: المخزّن 2026-12-04T22:00:00.000Z = 5 ديسمبر 12:00 ص بالقاهرة.
describe('cairoDay: يوم القاهرة من لحظة UTC', () => {
  it('اللحظة اللي بعد منتصف ليل القاهرة بتعرض يوم القاهرة مش يوم UTC', () => {
    expect(cairoDay('2026-12-04T22:00:00.000Z')).toBe('2026-12-05');
    expect(formatDate(cairoDay('2026-12-04T22:00:00.000Z'))).toContain('5');
  });
  it('اللحظة اللي قبل منتصف ليل القاهرة بتفضل على يومها', () => {
    expect(cairoDay('2026-12-04T21:59:00.000Z')).toBe('2026-12-04');
  });
  it('القيمة اللي مش لحظة بترجع فاضي (والعرض بيرجع «مش متاح»)', () => {
    expect(cairoDay('2026-12-05')).toBe('');
    expect(cairoDay(null)).toBe('');
    expect(formatDate(cairoDay('not-a-date'))).toBe('مش متاح');
  });
});

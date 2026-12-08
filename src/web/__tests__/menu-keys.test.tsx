// مفاتيح منيو الشل (6 ديسمبر 2026): React بيعتمد على مفتاح فريد لكل عنصر شقيق.
// المفتاح القديم كان (page + tab) وبس، فبندين بيوصلوا لنفس الصفحة في نفس المجموعة
// (مثال: «الأرباح والخسائر» و«ميزان المراجعة» و«التقرير المالي» كلهم ledgerReports)
// كانوا بياخدوا نفس المفتاح — React كان بيحذّر وممكن يسقط عنصر من المنيو.
// التست ده بيتأكد من البيانات الفعلية للمنيو، مش snapshot.
import { describe, expect, it } from 'vitest';
import { SECTIONS, menuKey, type MenuItem } from '../shell/sections';

const dupes = (items: MenuItem[], where: string) => {
  const seen = new Map<string, string>();
  const out: string[] = [];
  for (const item of items) {
    const k = menuKey(item);
    if (seen.has(k)) out.push(`${where}: «${seen.get(k)}» و«${item.label}» ليهم نفس المفتاح (${k})`);
    else seen.set(k, item.label);
    if (item.children?.length) out.push(...dupes(item.children, `${where} › ${item.label}`));
  }
  return out;
};

describe('مفاتيح منيو الشل — مفيش تكرار بين أي عنصرين شقيقين', () => {
  it('كل مجموعة (وأي مستوى تحتها) مفاتيحها فريدة', () => {
    const problems = SECTIONS.flatMap(sec => dupes(sec.items, sec.label));
    expect(problems).toEqual([]);
  });

  it('المفتاح بيفرّق بين بندين لنفس الصفحة في نفس المجموعة', () => {
    const samePage: MenuItem[] = [
      { label: 'الأرباح والخسائر', page: 'ledgerReports' },
      { label: 'ميزان المراجعة', page: 'ledgerReports' },
      { label: 'التقرير المالي', page: 'ledgerReports' },
      { label: 'المدفوعات', page: 'billing', args: { tab: 'payments' } },
    ];
    const keys = samePage.map(menuKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('نفس البند بيطلع نفس المفتاح في كل مرة (ثابت بين الرندرات)', () => {
    const item: MenuItem = { label: 'المدفوعات', page: 'billing', args: { tab: 'payments' } };
    expect(menuKey(item)).toBe(menuKey({ ...item }));
  });
});

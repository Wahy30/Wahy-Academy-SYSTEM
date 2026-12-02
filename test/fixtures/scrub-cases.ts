// Shared fixtures for the scrub gate (one module, imported by the gate test only). Fictional data only.
// Expected values are exact full-string matches. Source: the gate spec's leak families L1-L5, L7 and the false-positive set F1-F6.
export interface ScrubCase { id: string; input: string; expected: string; names?: string[] }
export const LEAK_CASES: ScrubCase[] = [
  { id: 'L1-1', input: 'اتصل بينا 0100\u200e123\u200e4567', expected: 'اتصل بينا [رقم]' },
  { id: 'L1-2', input: 'الرقم ۰۱۰۰۱۲۳۴۵۶۷', expected: 'الرقم [رقم]' },
  { id: 'L1-3', input: '０１００１２３４５６７', expected: '[رقم]' },
  { id: 'L1-4', input: 'موبايلي +20 100 123 4567', expected: 'موبايلي [رقم]' },
  { id: 'L1-5', input: '+20 (0)100 123 4567', expected: '[رقم]' },
  { id: 'L1-6', input: 'التواصل ٠١٠٠١٢٣٤٥٦٧ ضروري', expected: 'التواصل [رقم] ضروري' },
  { id: 'L2-1', input: 'الإيميل ahmed\uff20gmail.com', expected: 'الإيميل [إيميل]' },
  { id: 'L2-2', input: 'أحمد@جيميل.كوم', expected: '[إيميل]' },
  { id: 'L2-3', input: 'name at gmail dot com', expected: '[إيميل]' },
  { id: 'L2-4', input: 'ابعت على fake.parent@exa', expected: 'ابعت على [إيميل]' },
  { id: 'L2-5', input: 'a.b@gmail.com\u200b', expected: '[إيميل]' },
  { id: 'L3-1', input: 'كلمني wa.me/201001234567', expected: 'كلمني [لينك]' },
  { id: 'L3-2', input: 'instagram.com/someone.name', expected: '[لينك]' },
  { id: 'L3-3', input: '@someone_handle', expected: '[حساب]' },
  { id: 'L3-4', input: 't.me/channelname', expected: '[لينك]' },
  { id: 'L4-1', input: 'رقم العملية MP-240515-XYZ-12345', expected: 'رقم العملية [مرجع]' },
  { id: 'L4-2', input: 'MP240515XYZ12345678', expected: '[مرجع]' },
  { id: 'L4-3', input: 'TXN٩٨٧٦٥٤٣٢١AB', expected: '[مرجع]' },
  { id: 'L4-4', input: 'ref 1234567', expected: 'ref [مرجع]' },
  { id: 'L4-5', input: 'ID A12345678', expected: 'ID [مرجع]' },
  { id: 'L4-6', input: '550e8400-e29b-41d4-a716-446655440000', expected: '[مرجع]' },
  { id: 'L5-1', input: 'شارع التسعين، التجمع الخامس', expected: '[مكان]' },
  { id: 'L5-2', input: 'بحي الزمالك', expected: '[مكان]' },
  { id: 'L5-3', input: 'الدور ٣', expected: '[مكان]' },
  { id: 'L5-4', input: 'شقة ٣، عمارة النور، الدور التالت', expected: '[مكان]' },
  { id: 'L5-5', input: 'من القاهرة', expected: 'من [مكان]' },
  { id: 'L5-6', input: 'طابق ٣', expected: '[مكان]' },
];
export const KEEP_CASES: ScrubCase[] = [
  { id: 'F1', input: 'الأمر صحي وطبيعي جدا ومفيش مشكلة', expected: 'الأمر صحي وطبيعي جدا ومفيش مشكلة' },
  { id: 'F2', input: 'الموعد 2026-12-02', expected: 'الموعد 2026-12-02' },
  { id: 'F3', input: 'الأسعار 40.00 - 12.50', expected: 'الأسعار 40.00 - 12.50' },
  { id: 'F4', input: 'دفع 40.00 USD', expected: 'دفع 40.00 USD' },
  { id: 'F5', input: 'طابق الأوراق', expected: 'طابق الأوراق' },
  { id: 'F6', input: 'سنة 2026', expected: 'سنة 2026' },
];
/** Gaps that stay open until the owner decides. The gate fails while this list is not empty (no silent exclusions). */
export const KNOWN_GAPS = ['GAP-1 spoken digits', 'GAP-2 district with no keyword', 'GAP-3 people not in the names list', 'GAP-4 short identifiers', 'GAP-5 gazetteer ambiguity'] as const;

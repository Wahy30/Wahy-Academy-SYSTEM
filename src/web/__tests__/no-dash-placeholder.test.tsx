// م216: «—» لقيمة مجهولة ممنوع يظهر لأي مستخدم. «غير متاح» لو السيستم مش قادر يجيبها، «غير محدد» لو الحقل فاضي،
// «أسرة بدون اسم» / «طفل بدون اسم» للأسماء. الشرطة الزخرفية (فواصل جمل، نطاقات، aria-label) مسموحة؛ الممنوع هو الشرطة لوحدها كقيمة.
import { describe, expect, it } from 'vitest';

const files = import.meta.glob(['../../**/*.ts', '../../**/*.tsx', '!../../**/__tests__/**', '!../../**/*.test.*', '!../../contracts/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
describe('no «—» as a stand-in value', () => {
  it('scans the UI sources and finds none', () => {
    expect(Object.keys(files).length).toBeGreaterThan(100);
    const hits: string[] = [];
    for (const [path, src] of Object.entries(files)) {
      for (const m of src.matchAll(/(['"`])—\1|<>—<\/>|>—<\/|«—»/g)) hits.push(path + ' @' + m.index);
    }
    expect(hits).toEqual([]);
  });
});

import { describe, it, expect } from 'vitest';

// ملف مؤقت على فرع تجريبي بس: الغرض منه إنه يفشل عمدًا
// عشان نتأكد إن بوابة الفشل المعروفة بتوقف البيلد على أي فاشل جديد.
describe('gate proof (throwaway branch)', () => {
  it('deliberately fails so the gate has to stop the build', () => {
    expect(1).toBe(2);
  });
});

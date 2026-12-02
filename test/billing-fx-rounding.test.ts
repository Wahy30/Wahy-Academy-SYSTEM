// Gemini second opinion R1 (verified at tip): expectedEgp rounded half-up via (x*r+half)/scale, which is
// asymmetric for negative amounts (BigInt division truncates toward zero), so a conversion and its exact
// negation could differ by 1 piastre. Sign-symmetric rounding keeps positive behavior identical.
import { describe, expect, it } from 'vitest';
import { expectedEgp } from '../src/modules/billing/ledger-fx';
describe('R1: expectedEgp rounds sign-symmetrically', () => {
  it('exact negation for a wide sweep of amounts and rates', () => {
    let seed = 20261202;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
    for (let i = 0; i < 10_000; i++) {
      const x = 1 + (rnd() % 10_000_000), r = 1 + (rnd() % 100_000_000);
      expect(expectedEgp(-x, r)).toBe(-expectedEgp(x, r));
    }
  });
  it('positive rounding behavior is unchanged (half up)', () => {
    expect(expectedEgp(150, 48_500_000)).toBe(7275); // 150 × 48.5 بالظبط
    expect(expectedEgp(618_829_656, 1_500_000)).toBe(928_244_484); // زوج Gemini: 618829656 × 1.5
    expect(expectedEgp(-618_829_656, 1_500_000)).toBe(-928_244_484);
    expect(expectedEgp(1, 1_500_000)).toBe(2); // 1.5 → 2 (half up)
    expect(expectedEgp(1, 1_499_999)).toBe(1); // 1.4999999 → 1
    expect(expectedEgp(0, 48_500_000)).toBe(0);
    expect(Object.is(expectedEgp(0, 48_500_000), -0)).toBe(false); // مفيش صفر سالب
    expect(Object.is(expectedEgp(-0, 48_500_000), -0)).toBe(false);
  });
});

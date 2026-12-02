// CodeQL js/biased-csprng-generation: byte % n must not be used for alphabets that do not divide 256.
import { describe, expect, it } from 'vitest';
import { randomFromAlphabet } from '../src/shared/crypto';
import { randomTokenSalt } from '../src/modules/assistant/prompt';
describe('randomFromAlphabet (rejection sampling)', () => {
  it('rejects bytes in the biased tail: with n=36 only bytes below 252 are used', () => {
    const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const feed = [255, 254, 253, 252, 0, 35, 36, 251];
    // 255..252 rejected; 0 -> '0', 35 -> 'Z', 36 -> '0', 251 -> alphabet[251 % 36]
    expect(randomFromAlphabet(alphabet, 4, () => Uint8Array.from(feed))).toBe('0Z0' + alphabet[251 % 36]);
  });
  it('every symbol is equally likely over all 256 byte values (exact count, no bias)', () => {
    for (const alphabet of ['23456789ABCDEFGHJKMNPQRSTUVWXYZ', '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ']) {
      const all = Uint8Array.from({ length: 256 }, (_, i) => i), out = randomFromAlphabet(alphabet, 100000, () => all);
      const counts = new Map<string, number>();
      for (const ch of out) counts.set(ch, (counts.get(ch) ?? 0) + 1);
      expect(new Set(counts.values()).size <= 2).toBe(true); // 100000 is not a multiple of n, so counts differ by at most one full pass
      const max = Math.max(...counts.values()), min = Math.min(...counts.values());
      expect(max - min).toBeLessThanOrEqual(1);
    }
  });
  it('real generators keep alphabet and length', () => { expect(randomTokenSalt()).toMatch(/^[0-9A-Z]{6}$/); });
  it('rejects a bad alphabet', () => { expect(() => randomFromAlphabet('a', 3)).toThrow(); });
});

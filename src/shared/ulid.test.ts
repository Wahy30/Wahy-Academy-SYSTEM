import { describe, expect, it } from 'vitest';
import { ulid } from './ulid';

describe('ulid', () => {
  it('26 حرف ومترتب بالوقت', () => {
    const a = ulid(1_700_000_000_000);
    const b = ulid(1_700_000_000_001);
    expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(a.slice(0, 10) < b.slice(0, 10)).toBe(true);
  });
});

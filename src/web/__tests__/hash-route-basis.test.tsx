import { expect, it } from 'vitest';
import { parseHash, toHash } from '../hash-route';
it('keeps the funnel basis through the hash so the home card and the report open on the same basis', () => {
  const r = parseHash('#/reports?tab=funnel&basis=first_conversation');
  expect(r?.args).toEqual({ tab: 'funnel', basis: 'first_conversation' });
  expect(toHash(r!)).toBe('#/reports?tab=funnel&basis=first_conversation');
  expect(parseHash('#/reports?tab=funnel&basis=other')?.args).toEqual({ tab: 'funnel' });
});

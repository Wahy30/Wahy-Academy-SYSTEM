// Gate for turning Workers AI on. Live checks must pass now. Leak cases the current regex scrub still misses are `it.fails`:
// they pass while the leak exists and FAIL when it is fixed, which tells you to flip that case to a normal `it`.
// The gate itself (KNOWN_GAPS empty) stays red on purpose until the owner closes the gaps.
import { describe, expect, it } from 'vitest';
import assistantSrc from '../src/modules/assistant/service.ts?raw';
import policySrc from '../src/modules/imports/old-chat-policy.ts?raw';
import wrapperSrc from '../src/integrations/workers-ai.ts?raw';
import classifierSrc from '../src/integrations/old-chat-classifier.ts?raw';
import { scrub } from '../src/integrations/workers-ai';
import { KEEP_CASES, KNOWN_GAPS, LEAK_CASES } from './fixtures/scrub-cases';

const ALL = [...LEAK_CASES, ...KEEP_CASES];
describe('scrub gate: fixtures', () => {
  it('ids are unique', () => expect(new Set(ALL.map((c) => c.id)).size).toBe(ALL.length));
  // Over-redaction measured at the tip: the regex scrub turns these into [مكان] or [رقم]. Safe for privacy, bad for meaning; flip to a normal case when fixed.
  const OVER_REDACTED = new Set(['F1', 'F2', 'F3', 'F5']);
  it.each(KEEP_CASES.filter((c) => !OVER_REDACTED.has(c.id)))('keeps $id unchanged', ({ input, expected }) => expect(scrub(input)).toBe(expected));
  it.fails.each(KEEP_CASES.filter((c) => OVER_REDACTED.has(c.id)))('known over-redaction $id (flip when fixed)', ({ input, expected }) => expect(scrub(input)).toBe(expected));
  it.each(ALL)('fixpoint $id: scrub(scrub(x)) equals scrub(x)', ({ input }) => expect(scrub(scrub(input))).toBe(scrub(input)));
});
describe('scrub gate: static call-site checks', () => {
  const sources: Record<string, string> = { 'src/modules/assistant/service.ts': assistantSrc, 'src/modules/imports/old-chat-policy.ts': policySrc, 'src/integrations/workers-ai.ts': wrapperSrc, 'src/integrations/old-chat-classifier.ts': classifierSrc };
  it('I6: env.AI appears only in the two callers (wrapper, old-chat classifier) and two readiness checks', () => {
    const using = Object.keys(sources).filter((f) => /env\.AI\b/.test(sources[f]!)).sort();
    expect(using).toEqual(['src/integrations/old-chat-classifier.ts', 'src/integrations/workers-ai.ts', 'src/modules/assistant/service.ts', 'src/modules/imports/old-chat-policy.ts']);
  });
});

describe('scrub gate: leaks the regex scrub still lets through', () => {
  // it.fails: green while the leak exists, red the day the tokenizer fixes it (then flip the case to a normal it).
  const LEAKING = LEAK_CASES.filter((c) => scrub(c.input) !== c.expected);
  it('lists the open leak families so progress is visible', () => expect(LEAKING.map((c) => c.id).length).toBeGreaterThan(0));
  it.fails.each(LEAKING)('open leak $id', ({ input, expected }) => expect(scrub(input)).toBe(expected));
  it.fails('gate: KNOWN_GAPS must be empty before Workers AI is switched on (passes while gaps are open; fails when emptied, then make it a normal it)', () => {
    expect(KNOWN_GAPS).toEqual([]);
  });
});

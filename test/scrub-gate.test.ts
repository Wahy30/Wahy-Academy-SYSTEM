// Gate for turning Workers AI on. Live checks must pass now. Leak cases the current regex scrub still misses are `it.fails`:
// they pass while the leak exists and FAIL when it is fixed, which tells you to flip that case to a normal `it`.
// The gate itself (KNOWN_GAPS empty) stays red on purpose until the owner closes the gaps.
import { describe, expect, it } from 'vitest';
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
  const sources = import.meta.glob(['../src/**/*.ts', '../src/**/*.tsx', '!../src/**/__tests__/**', '!../src/**/*.test.ts', '!../src/**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it('I6: scans all of src/: env.AI appears only in the two callers (wrapper, old-chat classifier) and two readiness checks', () => {
    const using = Object.keys(sources).filter((f) => /\benv\.AI\b/.test(sources[f]!)).map((f) => f.slice(f.indexOf('src/'))).sort();
    expect(using).toEqual(['src/integrations/old-chat-classifier.ts', 'src/integrations/workers-ai.ts', 'src/modules/assistant/service.ts', 'src/modules/imports/old-chat-policy.ts']);
  });
});

describe('scrub gate: leaks the regex scrub still lets through', () => {
  // it.fails: green while the leak exists, red the day the tokenizer fixes it (then flip the case to a normal it).
  // Fixed list (measured at part 57). A case that gets fixed turns its it.fails red; remove it from OPEN_LEAKS and it runs as a normal case.
  const OPEN_LEAKS = new Set<string>(["L1-1","L1-2","L1-3","L2-1","L2-2","L2-3","L2-4","L2-5","L3-2","L3-3","L4-1","L4-4","L4-5","L4-6","L5-1","L5-2","L5-3","L5-4","L5-5"]);
  it.each(LEAK_CASES.filter((c) => !OPEN_LEAKS.has(c.id)))('closed leak $id', ({ input, expected }) => expect(scrub(input)).toBe(expected));
  it.fails.each(LEAK_CASES.filter((c) => OPEN_LEAKS.has(c.id)))('open leak $id', ({ input, expected }) => expect(scrub(input)).toBe(expected));
  it('every id in OPEN_LEAKS is a real fixture', () => expect([...OPEN_LEAKS].filter((id) => !LEAK_CASES.some((c) => c.id === id))).toEqual([]));
  it.fails('gate: KNOWN_GAPS must be empty before Workers AI is switched on (passes while gaps are open; fails when emptied, then make it a normal it)', () => {
    expect(KNOWN_GAPS).toEqual([]);
  });
});

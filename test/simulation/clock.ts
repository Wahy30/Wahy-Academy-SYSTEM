import { vi } from 'vitest';

export const INITIAL_CLOCK = '2026-01-15T12:00:00.000Z';

/** Date only: never fake asynchronous workerd/D1 scheduling or crypto. */
export function startClock() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INITIAL_CLOCK));
  return {
    now: () => new Date(),
    advance(ms: number) {
      if (!Number.isSafeInteger(ms) || ms < 0 || !Number.isFinite(new Date(Date.now() + ms).getTime())) throw new Error('invalid simulation clock advance');
      vi.setSystemTime(new Date(Date.now() + ms));
      return new Date();
    },
    restore: () => vi.useRealTimers(),
  };
}

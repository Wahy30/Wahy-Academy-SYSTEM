import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { INITIAL_CLOCK, startClock } from './clock';
import { SEED, createSimulationApi, seedAcademy, seedPlan } from './seed';
import { smokeScenario } from './scenarios';
import { collectMetrics } from './metrics';
import { checkInvariants, type Finding } from './invariants';

it('F1: seeds a fictional academy and exercises one real booking path', async () => {
  const clock = startClock();
  const findings: Finding[] = [];
  let stage = 'clock/seed', metrics: Awaited<ReturnType<typeof collectMetrics>> | null = null;
  try {
    expect(clock.now().toISOString()).toBe(INITIAL_CLOCK);
    expect(seedPlan(SEED)).toEqual(seedPlan(SEED));
    expect(seedPlan(SEED + 1)).not.toEqual(seedPlan(SEED));
    const api = createSimulationApi(clock.now), academy = await seedAcademy(api, clock.now);
    stage = 'smoke';
    const bookingClock = clock.advance(60 * 60_000).toISOString();
    expect(bookingClock).toBe('2026-01-15T13:00:00.000Z');
    const smoke = await smokeScenario(api, academy);
    stage = 'metrics/invariants';
    metrics = await collectMetrics(env.DB);
    findings.push(...await checkInvariants(env.DB, metrics, smoke, bookingClock));
  } catch (error) {
    findings.push({ id: 'SIM-F-004', check: `harness/scenario failure: ${stage}`, evidence: error instanceof Error ? error.message : String(error) });
  } finally {
    clock.restore();
  }
  console.log(JSON.stringify({ phase: 'F1', seed: SEED, initialClock: INITIAL_CLOCK, metrics, findings }));
  expect(findings, JSON.stringify(findings)).toEqual([]);
});

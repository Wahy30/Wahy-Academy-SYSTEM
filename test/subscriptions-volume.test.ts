// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import process from 'node:process';
import { addDays, CAIRO_TZ, localDate, zonedToUtc } from '../src/shared/time';
import { generateBatch, horizonDays } from '../src/modules/subscriptions/service';
import { GENERATE_BATCH, GENERATE_JOB } from '../src/modules/subscriptions/keys';
import { def as subscriptionsDef } from '../src/modules/subscriptions/module';
import { TxImpl } from '../src/worker/tx';
import { createCard, n, req, resetFamilies } from './support/families-harness';

const TEACHER_COUNT = 3;
const SUBSCRIPTION_COUNT = 12;
const LESSONS_PER_WEEK = 5;
const MIN_LESSONS = 100;
const TEST_TIMEOUT = 120_000;
const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const heapUsed = (): number | null => {
  try { return process.memoryUsage().heapUsed; }
  catch { return null; } // Memory metrics may be unavailable inside workerd.
};
const roundMs = (ms: number) => Math.round(ms * 100) / 100;
type SubscriptionRow = { id: string; lessons_generated_until: string | null };
type LessonRow = { id: string; subscription_id: string; starts_at: string };

async function createTeachers(): Promise<string[]> {
  const ids: string[] = [];
  const at = new Date().toISOString();
  const users = ['u_teacher', 'u_teacher2', 'u_teacher_volume'];
  const names = ['Fake Teacher Alpha', 'Fake Teacher Beta', 'Fake Teacher Gamma'];
  // The existing harness provides two teacher accounts; add one local fixture.
  await env.DB.prepare(`INSERT INTO users (id, name, username, password_hash, role, active, created_at, updated_at) VALUES (?1, ?2, ?1, 'x', 'teacher', 1, ?3, ?3)`).bind(users[2], names[2], at).run();
  for (let i = 0; i < TEACHER_COUNT; i++) {
    const r = await req('POST', '/teachers', 'admin', {
      name: names[i], gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 2400, user_id: users[i],
    });
    expect(r.status, `Teacher creation ${i}: ${JSON.stringify(r.json)}`).toBe(201);
    const id = r.json.teacher.id as string;
    ids.push(id);
    for (let weekday = 0; weekday < 7; weekday++) {
      const slot = await req('POST', `/teachers/${id}/availability`, 'admin', { weekday, start_local: '08:00', end_local: '23:00' });
      expect(slot.status, `Availability ${i}/${weekday}: ${JSON.stringify(slot.json)}`).toBe(201);
    }
  }
  return ids;
}

async function createChildren(): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < SUBSCRIPTION_COUNT; i++) {
    const phone = `+121255501${String(i).padStart(2, '0')}`;
    const card = await createCard(phone, { timezone: 'America/New_York' });
    const child = await req('POST', `/families/${card.family.id}/children`, 'admin', { name: 'Fake Child' });
    expect(child.status, `Child creation ${i}: ${JSON.stringify(child.json)}`).toBe(201);
    ids.push(child.json.children[0].id as string);
  }
  return ids;
}

async function createSubscriptions(teacherIds: string[], childIds: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < childIds.length; i++) {
    const hour = 9 + Math.floor(i / TEACHER_COUNT) * 2;
    const startLocal = `${String(hour).padStart(2, '0')}:00`;
    const r = await req('POST', '/subscriptions', 'coordinator', {
      child_id: childIds[i], teacher_id: teacherIds[i % TEACHER_COUNT], package_id: 'pkg_m30_w5', currency: 'USD', tz: CAIRO_TZ,
      schedules: Array.from({ length: LESSONS_PER_WEEK }, (_, weekday) => ({ weekday, start_local: startLocal })),
    });
    expect(r.status, `Subscription creation ${i}: ${JSON.stringify(r.json)}`).toBe(201);
    ids.push(r.json.subscription.id as string);
  }
  return ids;
}

const readSubscriptions = async (ids: string[]) => (await env.DB.prepare(
  `SELECT id, lessons_generated_until FROM subscriptions WHERE id IN (SELECT value FROM json_each(?1)) AND deleted_at IS NULL ORDER BY id`,
).bind(JSON.stringify(ids)).all<SubscriptionRow>()).results;

const readLessons = async (ids: string[]) => (await env.DB.prepare(
  `SELECT id, subscription_id, starts_at FROM lessons WHERE subscription_id IN (SELECT value FROM json_each(?1)) AND deleted_at IS NULL ORDER BY subscription_id, starts_at, id`,
).bind(JSON.stringify(ids)).all<LessonRow>()).results;

async function runGeneration(now: Date) {
  let cursor: string | null = null, processed = 0, batches = 0;
  // Exercise the production batch size and commit through the real Tx runtime.
  const maxBatches = Math.ceil(SUBSCRIPTION_COUNT / GENERATE_BATCH) + 2;
  for (let i = 0; i < maxBatches; i++) {
    const tx = new TxImpl({ db: env.DB, module: subscriptionsDef, actor: `job:${GENERATE_JOB}`, now: () => now, runtimeCommitOnly: true });
    const result = await generateBatch(env.DB, tx, cursor, now, GENERATE_BATCH);
    await tx.commitByRuntime();
    batches++;
    processed += result.processed;
    if (result.done) return { processed, batches };
    expect(result.cursor, 'Generation cursor must advance').not.toBe(cursor);
    cursor = result.cursor;
  }
  throw new Error('Generation did not finish within the expected number of batches');
}

function assertUniqueLessons(lessons: LessonRow[]) {
  const keys = lessons.map((l) => `${l.subscription_id}|${l.starts_at}`);
  expect(new Set(keys).size, 'Duplicate subscription_id + starts_at').toBe(lessons.length);
}

describe('T07-08 / P1-T07-08 — local subscription generation volume', () => {
  it('generates 100+ lessons, advances every watermark and remains idempotent', async () => {
    await resetFamilies();
    await env.DB.prepare(seedSql()).run();
    expect(await horizonDays(env.DB)).toBe(14);

    const teacherIds = await createTeachers();
    const childIds = await createChildren();
    const creationToday = localDate(new Date(), CAIRO_TZ);
    const heapBefore = heapUsed();

    const createStart = performance.now();
    const subscriptionIds = await createSubscriptions(teacherIds, childIds);
    const creationMs = performance.now() - createStart;
    const heapAfterCreation = heapUsed();

    const initialSubscriptions = await readSubscriptions(subscriptionIds);
    const initialLessons = await readLessons(subscriptionIds);
    expect(initialSubscriptions).toHaveLength(SUBSCRIPTION_COUNT);
    expect(new Set(subscriptionIds).size).toBe(SUBSCRIPTION_COUNT);
    expect(initialLessons.length).toBeGreaterThanOrEqual(MIN_LESSONS);
    assertUniqueLessons(initialLessons);

    for (const sub of initialSubscriptions) {
      expect(sub.lessons_generated_until).not.toBeNull();
      expect(sub.lessons_generated_until! >= addDays(creationToday, 13)).toBe(true);
      expect(initialLessons.some((l) => l.subscription_id === sub.id)).toBe(true);
    }

    // Move the clock forward seven days so scheduled generation performs real work.
    const generationDate = addDays(localDate(new Date(), CAIRO_TZ), 7);
    const generationNow = zonedToUtc(generationDate, '05:00', CAIRO_TZ);
    const expectedWatermark = addDays(generationDate, 13);

    const heapBeforeBatch = heapUsed();
    const batchStart = performance.now();
    const batch = await runGeneration(generationNow);
    const batchMs = performance.now() - batchStart;
    const heapAfterBatch = heapUsed();

    const finalSubscriptions = await readSubscriptions(subscriptionIds);
    const finalLessons = await readLessons(subscriptionIds);

    // Re-run the same scheduled generation at exactly the same instant.
    const repeatStart = performance.now();
    const repeat = await runGeneration(generationNow);
    const repeatMs = performance.now() - repeatStart;
    const heapAfterRepeat = heapUsed();
    const repeatedLessons = await readLessons(subscriptionIds);

    console.log('VOLUME METRICS', JSON.stringify({
      task: 'P1-T07-08',
      environment: 'local-workerd',
      teachers: teacherIds.length,
      subscriptions: subscriptionIds.length,
      lessons_per_week: LESSONS_PER_WEEK,
      horizon_days: 14,
      create_subscriptions_wall_ms: roundMs(creationMs),
      scheduled_generation_wall_ms: roundMs(batchMs),
      repeated_generation_wall_ms: roundMs(repeatMs),
      heap_used_before_bytes: heapBefore,
      heap_used_after_creation_bytes: heapAfterCreation,
      heap_used_before_batch_bytes: heapBeforeBatch,
      heap_used_after_batch_bytes: heapAfterBatch,
      heap_used_after_repeat_bytes: heapAfterRepeat,
      heap_delta_bytes: heapBefore === null || heapAfterRepeat === null ? null : heapAfterRepeat - heapBefore,
      lessons_after_creation: initialLessons.length,
      lessons_added_by_batch: finalLessons.length - initialLessons.length,
      lessons_after_batch: finalLessons.length,
      lessons_after_repeat: repeatedLessons.length,
      lessons_added_by_repeat: repeatedLessons.length - finalLessons.length,
      generation_batches: batch.batches,
      repeated_batches: repeat.batches,
      memory_source: 'process.memoryUsage().heapUsed',
    }));

    // Functional assertions only: no timing or memory thresholds.
    expect(batch.processed).toBeGreaterThan(0);
    expect(finalLessons.length).toBeGreaterThan(initialLessons.length);
    expect(finalLessons.length - initialLessons.length).toBe(batch.processed);
    expect(finalLessons.length).toBeGreaterThanOrEqual(MIN_LESSONS);
    expect(finalSubscriptions).toHaveLength(SUBSCRIPTION_COUNT);
    assertUniqueLessons(finalLessons);

    const previousWatermarks = new Map(initialSubscriptions.map((s) => [s.id, s.lessons_generated_until]));
    for (const sub of finalSubscriptions) {
      const before = previousWatermarks.get(sub.id);
      expect(before).toBeTruthy();
      expect(sub.lessons_generated_until).toBe(expectedWatermark);
      expect(sub.lessons_generated_until! > before!).toBe(true);
      expect(finalLessons.filter((l) => l.subscription_id === sub.id).length)
        .toBeGreaterThan(initialLessons.filter((l) => l.subscription_id === sub.id).length);
    }

    expect(repeat.processed).toBe(0);
    expect(repeatedLessons).toEqual(finalLessons);
    expect(await readSubscriptions(subscriptionIds)).toEqual(finalSubscriptions);
    assertUniqueLessons(repeatedLessons);
    expect(await n('SELECT COUNT(*) AS n FROM lesson_conflicts WHERE deleted_at IS NULL')).toBe(0);
  }, TEST_TIMEOUT);
});
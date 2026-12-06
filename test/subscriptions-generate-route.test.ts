// قرار المالك 5 ديسمبر 2026: راوت يدوي يزنق توليد الحصص — مالك/أدمن بس، ونفس الـjob بتاع الـCron.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { req } from './support/families-harness';

const pending = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM jobs WHERE type='subscriptions.generateLessons' AND status IN ('queued','running')").first<{ n: number }>())!.n;

describe('POST /subscriptions/generate-lessons', () => {
  it('an owner queues one job and a second call does not queue another', async () => {
    const first = await req('POST', '/subscriptions/generate-lessons', 'owner');
    expect(first.status).toBe(200);
    expect(first.json).toEqual({ queued: true, batch_size: 10 });
    expect(await pending()).toBe(1);
    const second = await req('POST', '/subscriptions/generate-lessons', 'owner');
    expect(second.json).toEqual({ queued: false, batch_size: 10 });
    expect(await pending()).toBe(1);
  });
  it.each(['teacher', 'sales', 'coordinator', 'marketing', 'accountant'] as const)('%s gets 403', async role => {
    const r = await req('POST', '/subscriptions/generate-lessons', role);
    expect(r.status).toBe(403);
  });
});

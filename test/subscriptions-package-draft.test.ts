// قرار 5 ديسمبر: الباقة بلا سعر مش باقة — الباقة الجديدة بتتعمل مسودة (active=0) لحد ما يتحط لها سعر.
import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); });

describe('إنشاء باقة جديدة', () => {
  it('من غير active ← مسودة · ومع active:true ← نشطة · والعدد لحد 7 حصص', async () => {
    const draft = await req('POST', '/subscriptions/packages', 'owner', { lesson_minutes: 45, lessons_per_week: 6 });
    expect(draft.status).toBe(201);
    expect((await env.DB.prepare("SELECT active FROM packages WHERE key='m45_w6'").first<{ active: number }>())?.active).toBe(0);
    const live = await req('POST', '/subscriptions/packages', 'owner', { lesson_minutes: 60, lessons_per_week: 6, active: true });
    expect(live.status).toBe(201);
    expect((await env.DB.prepare("SELECT active FROM packages WHERE key='m60_w6'").first<{ active: number }>())?.active).toBe(1);
    // 8 حصص بره الحد — مرفوض بتحقق
    expect((await req('POST', '/subscriptions/packages', 'owner', { lesson_minutes: 30, lessons_per_week: 8 })).status).toBe(400);
  });
});

// تاريخ السريان المستقبلي (قرار 7 ديسمبر 2026): التغيير/الإيقاف بيتسجل بتاريخ سريان،
// والرفض لتاريخ ماضي في السيرفس مش في الفورم، والإلغاء بيسجل السبب والفاعل ومش بيمسح الصف.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { ApiError } from '../src/contracts/api';
import type { Tx } from '../src/contracts/module';
import { applyDueScheduledChanges, requireEffectiveDate } from '../src/modules/subscriptions/scheduled-changes';
import { createCard, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(seedSql()).run();
});

const TODAY = localDate(new Date());
const D1 = addDays(TODAY, 1);
const PKG = (m: number, w: number) => `pkg_m${m}_w${w}`;

async function teacher(user = 'u_teacher', over: Record<string, unknown> = {}) {
  const r = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: user, ...over });
  if (r.status !== 201) throw new Error(`teacher ${r.status}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
  return id;
}
async function family(phone: string) {
  const c = await createCard(phone, { timezone: 'America/New_York' });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  return { familyId: c.family.id as string, childId: (ch.json.children as any[])[0].id as string };
}
async function subscribed(childId: string, teacherId: string, m: number) {
  const r = await req('POST', '/subscriptions', 'coordinator', {
    child_id: childId, teacher_id: teacherId, package_id: PKG(m, 2), currency: 'USD', tz: CAIRO_TZ,
    schedules: [{ weekday: weekdayOf(D1), start_local: '19:00' }, { weekday: weekdayOf(addDays(D1, 3)), start_local: '19:00' }],
  });
  if (r.status !== 201) throw new Error(`subscribe ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.subscription as any;
}
const schedule = (subId: string, over: Record<string, unknown>) => req('POST', `/subscriptions/${subId}/scheduled-changes`, 'coordinator', over);

describe('تاريخ السريان — الحكم في السيرفس', () => {
  it('تاريخ ماضي مرفوض، والنهارده والمستقبل مقبولين', () => {
    expect(() => requireEffectiveDate(addDays(TODAY, -1), TODAY)).toThrow(ApiError);
    expect(requireEffectiveDate(TODAY, TODAY)).toBe(TODAY);
    expect(requireEffectiveDate(addDays(TODAY, 30), TODAY)).toBe(addDays(TODAY, 30));
    // مش تاريخ أصلاً
    expect(() => requireEffectiveDate('2026-13-01', TODAY)).toThrow(ApiError);
    expect(() => requireEffectiveDate(undefined, TODAY)).toThrow(ApiError);
  });

  it('الرفض بيسمّي الحقل effective_date للـAPI مش للفورم بس', async () => {
    const f = await family('+12125551101'), t = await teacher(), s = await subscribed(f.childId, t, 30);
    const r = await schedule(s.id, { kind: 'change', package_id: PKG(45, 2), effective_date: addDays(TODAY, -1) });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.json)).toContain('effective_date');
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM subscription_scheduled_changes').first<{ n: number }>()).toEqual({ n: 0 });
  });
});

describe('جدولة تغيير وإلغاؤه', () => {
  it('بيتسجل صف مجدول، والتاني مرفوض، والملغي بيفضل ظاهر بسببه وفاعله', async () => {
    const f = await family('+12125551102'), t = await teacher(), s = await subscribed(f.childId, t, 30);
    const first = await schedule(s.id, { kind: 'change', package_id: PKG(45, 2), effective_date: addDays(TODAY, 3) });
    expect(first.status).toBe(201);
    const id = first.json.id as string;
    const second = await schedule(s.id, { kind: 'stop', stop_reason_key: 'family_request', effective_date: addDays(TODAY, 5) });
    expect(second.status).toBe(409);

    const short = await req('POST', `/subscriptions/scheduled-changes/${id}/cancel`, 'coordinator', { reason: 'x' });
    expect(short.status).toBe(400);
    const ok = await req('POST', `/subscriptions/scheduled-changes/${id}/cancel`, 'coordinator', { reason: 'الأسرة غيّرت رأيها' });
    expect(ok.status).toBe(200);

    const list = await req('GET', `/subscriptions/${s.id}/scheduled-changes`, 'coordinator');
    expect(list.status).toBe(200);
    const row = (list.json.items as any[]).find((x) => x.id === id);
    // مفيش حذف: الصف ظاهر بحالته وسببه
    expect(row.status).toBe('cancelled');
    expect(row.cancel_reason).toBe('الأسرة غيّرت رأيها');
    expect(row.cancelled_by).toBeTruthy();
    // والاشتراك ما اتلمسش
    const live = await env.DB.prepare('SELECT status FROM subscriptions WHERE id=?1').bind(s.id).first<{ status: string }>();
    expect(live?.status).toBe('active');
  });
});

describe('تطبيق التغييرات المستحقة', () => {
  const fakeTx = () => {
    const queued: Array<{ sql: string; params: unknown[] }> = [];
    const tx = { run: (sql: string, params: unknown[] = []) => { queued.push({ sql, params }); } } as unknown as Tx;
    const flush = async () => { for (const q of queued) await env.DB.prepare(q.sql).bind(...q.params).run(); };
    return { tx, flush };
  };
  async function scheduled(subId: string, date: string) {
    const id = 'ssc_' + Math.random().toString(36).slice(2, 10);
    await env.DB.prepare(`INSERT INTO subscription_scheduled_changes(id, subscription_id, kind, effective_date, payload_json, status, created_at, created_by)
      VALUES(?1, ?2, 'change', ?3, '{}', 'scheduled', ?4, 'user:owner1')`).bind(id, subId, date, new Date().toISOString()).run();
    return id;
  }

  it('الصف المستحق بيتطبق مرة واحدة، واللي لسه مش وقته مبيتلمسش', async () => {
    // صف مجدول واحد لكل اشتراك (فهرس فريد جزئي) ← «اللي لسه مش وقته» على اشتراك تاني.
    const f = await family('+12125551103'), t = await teacher(), s = await subscribed(f.childId, t, 30);
    const f2 = await family('+12125551105'), t2 = await teacher('u_teacher2', { confirm_duplicate: true }), s2 = await subscribed(f2.childId, t2, 30);
    const due = await scheduled(s.id, TODAY);
    const later = await scheduled(s2.id, addDays(TODAY, 10));
    const { tx, flush } = fakeTx();
    const calls: string[] = [];
    const out = await applyDueScheduledChanges(env.DB, tx, new Date(), async (row, _p, effective) => {
      calls.push(`${row.id}@${effective}`);
      return { subscriptionId: 'sub_new_' + row.id };
    }, 10);
    await flush();
    expect(out.applied).toBe(1);
    expect(calls).toEqual([`${due}@${TODAY}`]);
    const applied = await env.DB.prepare('SELECT status, applied_at, applied_subscription_id FROM subscription_scheduled_changes WHERE id=?1').bind(due).first<any>();
    expect(applied.status).toBe('applied');
    expect(applied.applied_subscription_id).toBe('sub_new_' + due);
    const untouched = await env.DB.prepare('SELECT status FROM subscription_scheduled_changes WHERE id=?1').bind(later).first<any>();
    expect(untouched.status).toBe('scheduled');
  });

  it('الفشل بيتسجل على الصف بسبب — مش بيتبلع ومش بيفضل مجدول', async () => {
    const f = await family('+12125551104'), t = await teacher(), s = await subscribed(f.childId, t, 30);
    const id = await scheduled(s.id, TODAY);
    const { tx, flush } = fakeTx();
    const out = await applyDueScheduledChanges(env.DB, tx, new Date(), async () => { throw new Error('package not found'); }, 10);
    await flush();
    expect(out.failed).toBe(1);
    const row = await env.DB.prepare('SELECT status, failure_reason FROM subscription_scheduled_changes WHERE id=?1').bind(id).first<any>();
    expect(row.status).toBe('failed');
    expect(row.failure_reason).toContain('package not found');
  });
});

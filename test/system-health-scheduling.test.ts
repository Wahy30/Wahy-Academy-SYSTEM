// حماية الجدول (5 ديسمبر 2026): المولّد لازم يفضل قدام الأكاديمية.
// لو اشتراك نشط مالوش ولا حصة في الأسبوع الجاي، «صحة النظام» لازم تقولها صريح — مش تسيبها تتكتشف يوم الحصة.
import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { authorize } from '../src/worker/rbac';
import { readSystemHealth } from '../src/modules/reports/system-health';
import { ulid } from '../src/shared/ulid';
import { createCard, resetFamilies } from './support/families-harness';

const now = new Date('2026-12-05T20:00:00.000Z'), at = now.toISOString();
const auth = authorize({ kind: 'user', userId: 'u_owner', role: 'owner' }, 'system.health')!;
const read = () => readSystemHealth({ db: env.DB, auth }, new URLSearchParams(), now);
let seq = 0;

beforeAll(async () => { await resetFamilies(); }); // بتحضّر مستخدمي الطاقم (مالك/إدارة/منسّق) اللي إنشاء الأسرة بيعتمد عليهم

async function activeSub() {
  const f = (await createCard('+1202555' + String(2000 + ++seq))).family.id, t = ulid(), c = ulid(), s = ulid();
  await env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake schedule teacher','male',600,?2,?2)").bind(t, at).run();
  await env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake schedule child',?3,?3)").bind(c, f, at).run();
  await env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,status,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',900,'USD','2026-12-01','Africa/Cairo','active',?5,?5)").bind(s, c, f, t, at).run();
  return { family: f, teacher: t, sub: s };
}
const addLesson = (x: { family: string; teacher: string; sub: string }, startsAt: string) =>
  env.DB.prepare("INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,'scheduled',?6,?6)")
    .bind(ulid(), x.sub, x.family, x.teacher, startsAt, at).run();

describe('صحة النظام: مولّد الحصص لازم يفضل قدام الأسبوع الجاي', () => {
  it('اشتراك نشط من غير حصص في الأسبوع الجاي ← الحالة «متأخر» وبيقول كام اشتراك', async () => {
    const x = await activeSub();
    const r = await read();
    expect(r.scheduling).toMatchObject({ lookahead_days: 7, status: 'stale' });
    expect(r.scheduling.stale_active).toBeGreaterThanOrEqual(1);
    expect(r.scheduling.active_total).toBeGreaterThanOrEqual(1);
    // وبعد ما نحط حصة جوّه الأسبوع الجاي، الاشتراك ده مش «متأخر» تاني.
    await addLesson(x, '2026-12-09T15:00:00.000Z');
    const after = await read();
    expect(after.scheduling.status).toBe('ok');
    expect(after.scheduling.stale_active).toBe(0);
    expect(after.scheduling.last_lesson).toBe('2026-12-09T15:00:00.000Z');
  });
  it('الحصص الملغية مش بتحسب — اشتراك حصته الوحيدة في الأسبوع الجاي ملغية ← «متأخر»', async () => {
    const x = await activeSub();
    await env.DB.prepare("INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,status,changed_by_party,created_at,updated_at) VALUES(?1,?2,?3,?4,'2026-12-08T15:00:00.000Z',30,'cancelled','academy',?5,?5)")
      .bind(ulid(), x.sub, x.family, x.teacher, at).run();
    const r = await read();
    expect(r.scheduling.status).toBe('stale');
    expect(r.scheduling.stale_active).toBeGreaterThanOrEqual(1);
  });
});

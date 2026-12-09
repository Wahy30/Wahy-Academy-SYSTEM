// D6 (٩ ديسمبر ٢٠٢٦): الاشتراك كان بياخد تاريخ بداية بس، والجدول بيعرض حصص بعد النهاية.
// العمود `subscriptions.end_date` موجود من أول migration (نهاية غير شاملة) والتوليد بيحترمه —
// اللي كان ناقص: مسار الإنشاء بيكتب null بالسالب، والفورم مفيهوش خانة.
// التست ده بيثبّت العقد: النهاية بتتحفظ، ومفيش حصة تتولد يوم النهاية أو بعده، والنهاية قبل البداية مرفوضة.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

const D = addDays(localDate(new Date()), 1);
const PKG = 'pkg_m30_w2';

beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n')).run();
});

async function teacher() {
  const r = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher' });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) {
    const s = await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
    if (s.status !== 201) throw new Error(`slot ${s.status}`);
  }
  return id;
}
async function childId(phone: string) {
  const c = await createCard(phone);
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  return (ch.json.children as { id: string }[])[0]!.id;
}
function body(child: string, teacherId: string, extra: Record<string, unknown> = {}) {
  return {
    child_id: child, teacher_id: teacherId, package_id: PKG, currency: 'USD', tz: CAIRO_TZ, start_date: D,
    schedules: [{ weekday: weekdayOf(D), start_local: '16:00' }, { weekday: weekdayOf(addDays(D, 3)), start_local: '16:00' }],
    ...extra,
  };
}
const lessonsOf = (id: string) =>
  env.DB.prepare('SELECT COUNT(*) AS n, MIN(local_date) AS lo, MAX(local_date) AS hi FROM lessons WHERE subscription_id = ?1').bind(id).first<{ n: number; lo: string | null; hi: string | null }>();

describe('D6: تاريخ نهاية الاشتراك', () => {
  it('النهاية بتتحفظ، ومفيش حصة بتتولد يوم النهاية أو بعده', async () => {
    const t = await teacher(), child = await childId('+12125550801');
    const end = addDays(D, 6);
    const r = await req('POST', '/subscriptions', 'coordinator', body(child, t, { end_date: end }));
    expect(r.status).toBe(201);
    expect(r.json.subscription.end_date).toBe(end);
    const l = (await lessonsOf(r.json.subscription.id as string))!;
    expect(l.n).toBeGreaterThan(0);
    // نهاية غير شاملة: آخر يوم بيتولد فيه حصة هو اليوم اللي قبلها
    expect(l.hi! < end).toBe(true);
  });

  it('من غير نهاية = مفتوح زي الأول (مفيش تغيير في السلوك القديم)', async () => {
    const t = await teacher(), child = await childId('+12125550802');
    const r = await req('POST', '/subscriptions', 'coordinator', body(child, t));
    expect(r.status).toBe(201);
    expect(r.json.subscription.end_date).toBeNull();
    expect((await lessonsOf(r.json.subscription.id as string))!.n).toBeGreaterThan(0);
  });

  it('نهاية قبل البداية أو مساوية لها = رفض بسبب وحقل واضحين', async () => {
    const t = await teacher(), child = await childId('+12125550803');
    for (const end of [D, addDays(D, -1)]) {
      const r = await req('POST', '/subscriptions', 'coordinator', body(child, t, { end_date: end }));
      expect(r.status).toBe(400);
      expect(r.json.error.field).toBe('end_date');
    }
  });

  it('التغيير بيورّث نهاية القديم لو لسه جاية', async () => {
    const t = await teacher(), child = await childId('+12125550804');
    const end = addDays(D, 6);
    const first = await req('POST', '/subscriptions', 'coordinator', body(child, t, { end_date: end }));
    expect(first.status).toBe(201);
    const other = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher 2', gender: 'male', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher2' });
    const otherId = other.json.teacher.id as string;
    for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${otherId}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
    const changed = await req('POST', `/subscriptions/${first.json.subscription.id}/change`, 'coordinator', { teacher_id: otherId, expected_updated_at: first.json.subscription.updated_at });
    expect(changed.status).toBe(201);
    // المدة مش بتتمدّد بتغيير المدرس
    expect(changed.json.subscription.end_date).toBe(end);
  });
});

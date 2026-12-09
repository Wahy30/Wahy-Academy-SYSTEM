// ٩ ديسمبر ٢٠٢٦ (D4): قياس على ستيدج build 3d965f4283 — 14 من 15 موقع BookingError معاها publicReason، والموقع اللي ناقص
// هو التوليد الصارم (lesson-generation.ts): teacher_busy / child_busy / both_busy كانت بتروح من غير كود فالموظف يشوف الرسالة الإنجليزية.
// فحص الحجز المسبق (child_booking_conflict, teacher_schedule_clash) بيسبق التوليد في الطلب العادي، فالتست بيشغّل generate مباشرة
// بالطريقة اللي الطلب بيستدعيها (strict: true) ويحط الانشغال في `seen` — نفس المسار اللي بيكشف تعارض جوه نفس الدفعة.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { BookingError } from '../src/modules/subscriptions/booking';
import { generate, type BatchSeen, type GenSub } from '../src/modules/subscriptions/lesson-generation';
import { REASON_TEXT } from '../src/shared/reason-text';
import { CAIRO_TZ, cairoToday } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(seedSql()).run();
});

let seq = 0;
async function setup(withAvailability: boolean) {
  const t = await req('POST', '/teachers', 'admin', { name: `Gen Teacher ${++seq}`, gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher' });
  if (t.status !== 201) throw new Error(`teacher ${t.status} ${JSON.stringify(t.json)}`);
  const teacherId = t.json.teacher.id as string;
  if (withAvailability) for (let wd = 0; wd < 7; wd++) expect((await req('POST', `/teachers/${teacherId}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' })).status).toBe(201);
  const c = await createCard(`+1212555${4000 + ++seq}`, { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Gen Child' });
  const childId = (ch.json.children as any[])[0].id as string;
  const now = new Date();
  const sub: GenSub = {
    id: 'sub_gen_probe', family_id: c.family.id, child_id: childId, teacher_id: teacherId, status: 'active', start_date: cairoToday(now),
    end_date: null, pause_return_date: null, lessons_generated_until: null, schedule_tz: CAIRO_TZ,
  };
  // موعد كل يوم من الأسبوع الجاي عشان أي تاريخ في الشباك يقع عليه (الوقت 18:00 جوه الإتاحة).
  const scheds = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ id: `sch_gen_${weekday}`, subscription_id: sub.id, weekday, start_local: '18:00', tz: CAIRO_TZ }));
  return { sub, scheds, now, teacherId, childId };
}
const ALL_DAY: [number, number][] = [[0, 4_000_000_000_000]];
// generate بيرمي قبل أي كتابة في المسار الصارم، فالـtx مش بيتلمس.
const run = (x: Awaited<ReturnType<typeof setup>>, seen: BatchSeen) => generate(env.DB, {} as never, x.sub, x.scheds, 30, x.now, 14, { seen, strict: true });

async function caught(p: Promise<unknown>) {
  try { await p; } catch (e) { return e as BookingError; }
  throw new Error('expected strict generation to reject');
}

const cases = [
  { reason: 'teacher_busy', seen: (x: Awaited<ReturnType<typeof setup>>) => new Map([[`t:${x.teacherId}`, ALL_DAY]]) as BatchSeen },
  { reason: 'child_busy', seen: (x: Awaited<ReturnType<typeof setup>>) => new Map([[`c:${x.childId}`, ALL_DAY]]) as BatchSeen },
  { reason: 'both_busy', seen: (x: Awaited<ReturnType<typeof setup>>) => new Map([[`t:${x.teacherId}`, ALL_DAY], [`c:${x.childId}`, ALL_DAY]]) as BatchSeen },
] as const;

for (const c of cases) {
  it(`توليد صارم + ${c.reason} ← 409 conflict بكود ${c.reason} ونصه العربي`, async () => {
    const x = await setup(true);
    const e = await caught(run(x, c.seen(x)));
    expect(e.code).toBe('conflict');
    expect(e.reasonCode).toBe(c.reason);
    expect(e.reason).toBe('schedule_conflict'); // سبب الحجز الداخلي لمسارات الاستيراد ماتغيّرش
    expect(REASON_TEXT[c.reason]).toMatch(/[\u0600-\u06FF]/);
    expect(REASON_TEXT[c.reason]).not.toMatch(/جرّب تاني/);
  });
}

it('ميعاد برّا إتاحة المدرس في التوليد الصارم لسه teacher_unavailable (مفيش تغيير)', async () => {
  const x = await setup(false);
  const e = await caught(run(x, new Map()));
  expect(e.reasonCode).toBe('teacher_unavailable');
  expect(e.reason).toBe('teacher_unavailable');
});

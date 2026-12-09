// ٠٢١٠ (٩ ديسمبر ٢٠٢٦، قرار المالك): رقم مقروء للتضارب — CONF/YYYY/NNNNN.
// التستات بتقفل الشروط اللي المالك حددها: (١) أكتر من تضارب في نفس المعاملة ← أرقام متسلسلة مختلفة،
// (٢) تضارب اتقفل واتفتح تاني ← **نفس الرقم**، (٣) الـbackfill idempotent (تشغيله مرتين مبيغيّرش حاجة)،
// (٤) قراءة MAX محدودة بنطاق السنة (صفوف ٢٠٢٥ مش بتزحّف ترقيم ٢٠٢٦).
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { addDays, cairoToday, weekdayOf } from '../src/shared/time';
import { GENERATE_JOB } from '../src/modules/subscriptions/keys';
import { CRON_DAILY, handleScheduled } from '../src/worker/cron';
import { JOB_LEASE_MS, runJobBatch } from '../src/worker/jobs';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';

const clock = new Date('2026-11-25T03:00:00.000Z'), day = cairoToday(clock);
const advance = (at: Date, ticks = 1) => new Date(at.getTime() + ticks * JOB_LEASE_MS);
const ids = ['sub_cn_a', 'sub_cn_b', 'sub_cn_c'] as const;

beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter(l => !l.startsWith('--')).join('\n')).run();
});
afterEach(async () => {});

/** مدرس متاح ١٦:٠٠–٢٣:٠٠، و٣ اشتراكات بنفس اليوم والوقت: الأول بياخد حصة والتانيين تضارب — في نفس المعاملة. */
async function setup() {
  const t = await req('POST', '/teachers', 'admin', { name: 'Fake Conflict Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher' });
  expect(t.status).toBe(201);
  const teacher = t.json.teacher.id as string;
  for (let w = 0; w < 7; w++) expect((await req('POST', `/teachers/${teacher}/availability`, 'admin', { weekday: w, start_local: '16:00', end_local: '23:00' })).status).toBe(201);
  const weekday = weekdayOf(addDays(day, 1));
  for (const [i, id] of ids.entries()) {
    const f = await createCard('+120255502' + String(50 + i));
    const c = await req('POST', `/families/${f.family.id}/children`, 'admin', { name: 'Fake Conflict Child' });
    const at = clock.toISOString();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD',?5,'Africa/Cairo',?6,?6)").bind(id, c.json.children[0].id, f.family.id, teacher, day, at),
      env.DB.prepare("INSERT INTO schedules(id,subscription_id,weekday,start_local,tz,created_at,updated_at) VALUES(?1,?2,?3,'17:00','Africa/Cairo',?4,?4)").bind(id + '_0', id, weekday, at),
    ]);
  }
  return { teacher, weekday };
}
async function runGeneration(at: Date) {
  await handleScheduled(CRON_DAILY, env, frt, at);
  const row = await env.DB.prepare("SELECT id FROM jobs WHERE type=?1 AND status IN ('queued','running')").bind(GENERATE_JOB).first<{ id: string }>();
  expect(row).not.toBeNull();
  for (let tick = 0; tick < 8; tick++) {
    const result = await runJobBatch({ ...env }, frt, row!.id, advance(at, tick));
    if (result === 'done') return;
    expect(result).toBe('advanced');
  }
  throw new Error('generation job did not finish');
}
const numbers = async () => (await env.DB.prepare('SELECT conflict_no FROM lesson_conflicts ORDER BY conflict_no').all<{ conflict_no: string | null }>()).results.map(r => r.conflict_no);

it('(١) تضاربان في نفس المعاملة ← رقمين متسلسلين ومختلفين', async () => {
  await setup();
  await runGeneration(clock);
  // الأفق ١٤ يوم، فاليوم نفسه بيتكرر مرتين ← تضاربين لكل يوم = ٤ صفوف، كلهم في نفس المعاملة.
  expect(await n('SELECT COUNT(*) AS n FROM lesson_conflicts')).toBe(4);
  expect(await numbers()).toEqual(['CONF/2026/00001', 'CONF/2026/00002', 'CONF/2026/00003', 'CONF/2026/00004']);
});

it('(٢) تضارب اتقفل واتفتح تاني ← نفس الرقم', async () => {
  await setup();
  await runGeneration(clock);
  const before = await env.DB.prepare('SELECT id, conflict_no, subscription_id, schedule_id FROM lesson_conflicts ORDER BY conflict_no').first<{ id: string; conflict_no: string; subscription_id: string; schedule_id: string }>();
  expect(before?.conflict_no).toBe('CONF/2026/00001');
  // إلغاء التضارب (زي ما بيحصل لما الاشتراك يتقفل) ثم إرجاع علامة التوليد ليوم التضارب نفسه.
  await env.DB.prepare("UPDATE lesson_conflicts SET status='cancelled', resolution_key='dismissed', resolved_at=?2 WHERE id=?1").bind(before!.id, clock.toISOString()).run();
  await env.DB.prepare('UPDATE subscriptions SET lessons_generated_until=NULL WHERE id=?1').bind(before!.subscription_id).run();
  await runGeneration(advance(clock, 10));
  const after = await env.DB.prepare('SELECT conflict_no, status FROM lesson_conflicts WHERE id=?1').bind(before!.id).first<{ conflict_no: string | null; status: string }>();
  expect(after).toEqual({ conflict_no: 'CONF/2026/00001', status: 'open' });
  expect(await n('SELECT COUNT(*) AS n FROM lesson_conflicts')).toBe(4);
});

it('(٣) الـbackfill idempotent: تشغيله مرتين مبيغيّرش رقم ومبيضيفش جديد', async () => {
  const at = clock.toISOString();
  const f = await createCard('+12025550399');
  const c = await req('POST', `/families/${f.family.id}/children`, 'admin', { name: 'Backfill Child' });
  const t = await req('POST', '/teachers', 'admin', { name: 'Backfill Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher2' });
  const teacher = t.json.teacher.id as string;
  const sub = 'sub_bf_a';
  await env.DB.batch([
    env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD',?5,'Africa/Cairo',?6,?6)").bind(sub, c.json.children[0].id, f.family.id, teacher, day, at),
    env.DB.prepare("INSERT INTO schedules(id,subscription_id,weekday,start_local,tz,created_at,updated_at) VALUES('sch_bf',?1,1,'09:00','Africa/Cairo',?2,?2)").bind(sub, at),
  ]);
  // ثلاثة صفوف قديمة بلا رقم، بترتيب opened_at مختلف عن ترتيب الـid — الترتيب المعتمد: opened_at ثم id.
  const rows: [string, string, string][] = [['cf_bf_3', '2026-03-03T10:00:00.000Z', '2026-01-07'], ['cf_bf_1', '2026-01-01T10:00:00.000Z', '2026-01-05'], ['cf_bf_2', '2026-02-02T10:00:00.000Z', '2026-01-06']];
  for (const [id, opened, localDate] of rows) {
    await env.DB.prepare("INSERT INTO lesson_conflicts(id,subscription_id,family_id,schedule_id,local_date,teacher_id,starts_at,duration_min,reason_key,status,opened_at,created_at,updated_at) VALUES(?1,?2,?3,'sch_bf',?7,?4,?5,30,'teacher_busy','open',?6,?6,?6)")
      .bind(id, sub, f.family.id, teacher, opened, opened, localDate).run();
  }
  // نفس جملة ٠٢١٠ حرفيًا (سطر واحد: D1 exec بيقسّم على السطور).
  const BACKFILL = "UPDATE lesson_conflicts SET conflict_no = 'CONF/' || substr(datetime(opened_at, '+2 hours'), 1, 4) || '/' || substr('00000' || (SELECT COUNT(*) FROM lesson_conflicts c2 WHERE substr(datetime(c2.opened_at, '+2 hours'), 1, 4) = substr(datetime(lesson_conflicts.opened_at, '+2 hours'), 1, 4) AND (c2.opened_at < lesson_conflicts.opened_at OR (c2.opened_at = lesson_conflicts.opened_at AND c2.id <= lesson_conflicts.id))), -5) WHERE conflict_no IS NULL";
  await env.DB.exec(BACKFILL);
  const once = (await env.DB.prepare('SELECT id, conflict_no FROM lesson_conflicts ORDER BY id').all<{ id: string; conflict_no: string }>()).results;
  expect(once).toEqual([
    { id: 'cf_bf_1', conflict_no: 'CONF/2026/00001' },
    { id: 'cf_bf_2', conflict_no: 'CONF/2026/00002' },
    { id: 'cf_bf_3', conflict_no: 'CONF/2026/00003' },
  ]);
  await env.DB.exec(BACKFILL);
  expect((await env.DB.prepare('SELECT id, conflict_no FROM lesson_conflicts ORDER BY id').all()).results).toEqual(once);
});

it('(٤) قراءة MAX محدودة بالسنة: صف ٢٠٢٥ عالي الرقم مش بيأثر على ترقيم ٢٠٢٦', async () => {
  await setup();
  const f = await createCard('+12025550398');
  const c = await req('POST', `/families/${f.family.id}/children`, 'admin', { name: 'Year Child' });
  const t = await req('POST', '/teachers', 'admin', { name: 'Year Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher2' });
  const teacher = t.json.teacher.id as string;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES('sub_yr_a',?1,?2,?3,'pkg_m30_w2',1000,'USD',?4,'Africa/Cairo',?5,?5)").bind(c.json.children[0].id, f.family.id, teacher, day, clock.toISOString()),
    env.DB.prepare("INSERT INTO schedules(id,subscription_id,weekday,start_local,tz,created_at,updated_at) VALUES('sch_yr',?1,1,'09:00','Africa/Cairo',?2,?2)").bind('sub_yr_a', clock.toISOString()),
    // صف سنة ٢٠٢٥ برقم ٩٩ — لو قراءة MAX مش محدودة بالسنة، أول رقم في ٢٠٢٦ هيبقى ١٠٠.
    env.DB.prepare("INSERT INTO lesson_conflicts(id,subscription_id,family_id,schedule_id,local_date,teacher_id,starts_at,duration_min,reason_key,status,opened_at,created_at,updated_at,conflict_no) VALUES('cf_old',?1,?2,'sch_yr','2025-12-31',?3,'2025-12-31T09:00:00.000Z',30,'teacher_busy','open','2025-12-31T09:00:00.000Z','2025-12-31T09:00:00.000Z','2025-12-31T09:00:00.000Z','CONF/2025/00099')").bind('sub_yr_a', f.family.id, teacher),
  ]);
  await runGeneration(clock);
  const all = await numbers();
  expect(all).toContain('CONF/2026/00001');
  expect(all).toContain('CONF/2025/00099');
  expect(all).not.toContain('CONF/2026/00100');
});

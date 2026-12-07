// م٤: GET /lessons/:id — الرابط المباشر `#/lessons/<id>` بيفتح الحصة من غير ما يعدّي على القايمة.
// الشرط: نفس صف القايمة بالحرف، ونفس نطاق الصلاحية، و404 بالرسالة المركزية.
import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, req, resetFamilies } from './support/families-harness';

const at = '2026-01-01T12:00:00.000Z';
let lessonId = '';
beforeAll(async () => {
  await resetFamilies();
  const f = (await createCard('+12025550888')).family.id, c = ulid(), t = ulid(), s = ulid();
  lessonId = ulid();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)").bind(t, at),
    env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)").bind(c, f, at),
    env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,status,start_date,end_date,stop_reason_key,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','stopped','2026-01-01','2026-03-01','school_busy','Africa/Cairo',?5,?5)").bind(s, c, f, t, at),
    env.DB.prepare("INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at) VALUES(?1,?2,?3,?4,'2026-02-03T10:00:00.000Z',30,'held',?5,?5)").bind(lessonId, s, f, t, at),
  ]);
});

describe('lesson by id', () => {
  it('returns exactly the same row as the list for the same lesson', async () => {
    const list = await req('GET', '/lessons?from=2026-02-01&to=2026-02-20&limit=100', 'admin');
    expect(list.status).toBe(200);
    const row = (list.json.lessons as { id: string }[]).find((l) => l.id === lessonId);
    expect(row).toBeDefined();
    const one = await req('GET', '/lessons/' + lessonId, 'admin');
    expect(one.status).toBe(200);
    expect(one.json.lesson).toEqual(row);
  });
  it('an unknown id is the central not_found, not an empty page or a 500', async () => {
    const r = await req('GET', '/lessons/' + ulid(), 'admin');
    expect(r.status).toBe(404);
    expect(r.json.error.code).toBe('not_found');
  });
  it('a role without subscriptions.read is refused', async () => {
    const r = await req('GET', '/lessons/' + lessonId, 'marketing');
    expect(r.status).toBe(403);
  });
});

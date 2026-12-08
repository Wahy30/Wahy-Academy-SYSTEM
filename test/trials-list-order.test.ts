// قايمة التجارب زي أودو (طلب أحمد 7 ديسمبر): order=desc بيرجّع الأحدث الأول، ومن غيره الترتيب التصاعدي زي ما كان. بيانات وهمية.
import { env } from 'cloudflare:test';
import { beforeAll, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, req, resetFamilies } from './support/families-harness';

const at = '2026-01-01T12:00:00.000Z';
let ids: string[] = [];
beforeAll(async () => {
  await resetFamilies();
  await env.DB.prepare('DELETE FROM trials').run();
  const f = (await createCard('+12025550778')).family.id, c = ulid(), t = ulid();
  const times = ['2026-02-03T10:00:00.000Z', '2026-02-05T10:00:00.000Z', '2026-02-05T10:00:00.000Z', '2026-02-04T10:00:00.000Z'];
  ids = times.map(() => ulid());
  await env.DB.batch([
    env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)").bind(t, at),
    env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)").bind(c, f, at),
    ...times.map((st, i) => env.DB.prepare("INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,'attended',?6,?6)").bind(ids[i], c, f, t, st, at)),
  ]);
});
const list = async (extra = '') => { const r = await req('GET', '/trials?from=2026-02-01&to=2026-02-20&limit=100' + extra, 'admin'); return r; };

it('order=desc lists the newest trial first, id breaks ties; default stays ascending', async () => {
  const asc = (await list()).json.trials.map((x: { id: string }) => x.id) as string[];
  const desc = (await list('&order=desc')).json.trials.map((x: { id: string }) => x.id) as string[];
  expect(asc).toEqual([ids[0], ids[3], ...[ids[1]!, ids[2]!].sort()]);
  expect(desc).toEqual([...asc].reverse());
  expect((await list('&order=asc')).status).toBe(400);
});

// أداء: GET /lessons?after=<starts_at>|<id> بيكمّل بعد آخر صف بنفس ترتيب (starts_at,id): من غير تكرار ومن غير فجوة. بيانات وهمية.
import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, req, resetFamilies } from './support/families-harness';

const at = '2026-01-01T12:00:00.000Z';
let ids: string[] = [];
beforeAll(async () => {
  await resetFamilies();
  const f = (await createCard('+12025550777')).family.id, c = ulid(), t = ulid(), s = ulid();
  const stmts = [
    env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)").bind(t, at),
    env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)").bind(c, f, at),
    env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,status,start_date,end_date,stop_reason_key,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','stopped','2026-01-01','2026-03-01','school_busy','Africa/Cairo',?5,?5)").bind(s, c, f, t, at),
  ];
  // 7 حصص: اتنين منهم في نفس الوقت بالظبط عشان الترتيب بالـid يتجرب.
  const times = ['2026-02-03T10:00:00.000Z', '2026-02-03T11:00:00.000Z', '2026-02-03T11:00:00.000Z', '2026-02-04T10:00:00.000Z', '2026-02-05T10:00:00.000Z', '2026-02-06T10:00:00.000Z', '2026-02-07T10:00:00.000Z'];
  ids = times.map(() => ulid());
  times.forEach((st, i) => stmts.push(env.DB.prepare("INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,status,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,'held',?6,?6)").bind(ids[i], s, f, t, st, at)));
  await env.DB.batch(stmts);
});
const url = (extra = '') => '/lessons?from=2026-02-01&to=2026-02-20&limit=3' + extra;
const rows = async (extra = '') => { const r = await req('GET', url(extra), 'admin'); expect(r.status).toBe(200); return r.json.lessons as { id: string; starts_at: string }[]; };

describe('lessons after cursor', () => {
  it('pages cover every row once, in order, with no overlap and no gap', async () => {
    const all = (await req('GET', '/lessons?from=2026-02-01&to=2026-02-20&limit=100', 'admin')).json.lessons.map((l: { id: string }) => l.id) as string[];
    expect(all).toHaveLength(7);
    const seen: string[] = []; let page = await rows();
    for (let guard = 0; page.length && guard < 5; guard++) {
      seen.push(...page.map(l => l.id));
      const last = page[page.length - 1]!;
      page = await rows('&after=' + encodeURIComponent(last.starts_at + '|' + last.id));
    }
    expect(seen).toEqual(all);
  });
  it('a malformed cursor is a 400 and without it the old behaviour is unchanged', async () => {
    for (const bad of ['x', '2026-02-03T10:00:00.000Z', '2026-02-03T10:00:00.000Z|', "2026-02-03T10:00:00.000Z|a'b"]) expect((await req('GET', url('&after=' + encodeURIComponent(bad)), 'admin')).status).toBe(400);
    expect(await rows()).toHaveLength(3);
  });
  // شاشة الحصص زي أودو (7 ديسمبر): order=desc بيرجّع الأحدث الأول، والمؤشر بيمشي لورا من غير تكرار ولا فجوة.
  it('order=desc pages newest first with the same cursor, no overlap and no gap', async () => {
    const asc = (await req('GET', '/lessons?from=2026-02-01&to=2026-02-20&limit=100', 'admin')).json.lessons.map((l: { id: string }) => l.id) as string[];
    const seen: string[] = []; let page = await rows('&order=desc');
    for (let guard = 0; page.length && guard < 5; guard++) {
      seen.push(...page.map(l => l.id));
      const last = page[page.length - 1]!;
      page = await rows('&order=desc&after=' + encodeURIComponent(last.starts_at + '|' + last.id));
    }
    expect(seen).toEqual([...asc].reverse());
    expect((await req('GET', url('&order=asc'), 'admin')).status).toBe(400);
  });
});

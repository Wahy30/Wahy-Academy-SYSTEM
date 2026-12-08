// ترقيم قائمة الاشتراكات: مؤشر (start_date,id) بنفس ترتيب القايمة، والإجمالي ثابت عبر الصفحات، ومفيش صف بيتكرر
// (قواعد المالك ٨ ديسمبر ٢٠٢٦). بيانات وهمية، D1 محلي.
import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { ulid } from '../src/shared/ulid';
import { createCard, req, resetFamilies } from './support/families-harness';

const at = '2026-11-15T12:00:00.000Z';
const run = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).run();
type Page = { subscriptions: { id: string; start_date: string }[]; total: number; next_cursor: string | null };

beforeAll(async () => {
  await resetFamilies();
  const family = (await createCard('+12025550194', { parent_name: 'Fictional Pager Parent' })).family.id;
  const teacher = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake pager teacher','male',600,?2,?2)", teacher, at);
  for (let i = 1; i <= 5; i++) {
    const child = ulid();
    await run('INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)', child, family, 'Fake pager child ' + i, at);
    await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD',?5,'Africa/Cairo',?6,?6)", ulid(), child, family, teacher, '2026-01-0' + i, at);
  }
});

describe('ترقيم قائمة الاشتراكات', () => {
  it('المؤشر بيمشي على (start_date,id)، والإجمالي ثابت عبر الصفحات، ومفيش اشتراك بيتكرر', async () => {
    const p1 = await req('GET', '/subscriptions?limit=2', 'owner');
    expect(p1.status).toBe(200);
    const j1 = p1.json as Page;
    expect(j1.total).toBe(5);
    expect(j1.subscriptions).toHaveLength(2);
    expect(j1.next_cursor).toBe(`${j1.subscriptions[1]!.start_date}|${j1.subscriptions[1]!.id}`);
    const seen = new Set(j1.subscriptions.map((r) => r.id));
    let cursor: string | null = j1.next_cursor, pages = 1;
    while (cursor) {
      const p = await req('GET', `/subscriptions?limit=2&after=${encodeURIComponent(cursor)}`, 'owner');
      expect(p.status).toBe(200);
      const j = p.json as Page;
      expect(j.total).toBe(5);
      pages++;
      for (const r of j.subscriptions) { expect(seen.has(r.id)).toBe(false); seen.add(r.id); }
      cursor = j.next_cursor;
    }
    expect(seen.size).toBe(5);
    expect(pages).toBe(3);
  });
  it('صفحة ناقصة معناها آخر صفحة: مفيش مؤشر عليها', async () => {
    const j = (await req('GET', '/subscriptions?limit=10', 'owner')).json as Page;
    expect(j.subscriptions).toHaveLength(5);
    expect(j.next_cursor).toBeNull();
  });
  it('مؤشر مش صالح بيترفض 400 بدل ما يرجع أول صفحة', async () => {
    expect((await req('GET', '/subscriptions?after=garbage', 'owner')).status).toBe(400);
    expect((await req('GET', '/subscriptions?after=2026-01-01', 'owner')).status).toBe(400);
  });
});

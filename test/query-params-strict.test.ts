// حارس البارامترات: المسار اللي بيعلن بارامتر واحد على الأقل مينفعش يتجاهل مفتاح غريب بصمت.
// قرار المالك ٨ ديسمبر ٢٠٢٦: الرفض على المسارات اللي فيها فلتر، مش على الجدول كله.
import { beforeEach, expect, it } from 'vitest';
import { req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

async function teacher(name: string) {
  const r = await req('POST', '/teachers', 'admin', { name, gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600 });
  expect(r.status).toBe(201);
  return r.json.teacher.id as string;
}
const availability = (id: string, query: string) => req('GET', '/teachers/' + id + '/availability?' + query, 'admin');
const review = (query = '') => req('GET', '/imports/old-chats/upload/review' + query, 'owner');

it('availability: البارامترات المعلنة بتشتغل زي ما هي', async () => {
  const id = await teacher('Fake Teacher Declared');
  for (const q of ['from=2026-05-01&days=7', 'from=2026-05-01&days=7&client_tz=Africa/Cairo']) {
    expect((await availability(id, q)).status).toBe(200);
  }
});

it('availability: مفتاح غريب ← ٤٠٠ واسمه في الرد، مش تجاهل صامت', async () => {
  const id = await teacher('Fake Teacher Stray');
  const r = await availability(id, 'from=2026-05-01&days=7&bogus=1');
  expect(r.status).toBe(400);
  expect(r.json).toMatchObject({ error: { code: 'validation', reason: 'query_param_unsupported', field: 'bogus' } });
});

it('old chats review: المفتاح المعلن «after» بيشتغل، والغريب بيترفض بالاسم', async () => {
  expect((await review()).status).toBe(200);
  const r = await review('?bogus=1');
  expect(r.status).toBe(400);
  expect(r.json).toMatchObject({ error: { code: 'validation', reason: 'query_param_unsupported', field: 'bogus' } });
});

it('old chats review: مفتاح معلَن مكرر ← ٤٠٠ واسمه في الرد', async () => {
  const r = await review('?after=upload-v1-0001&after=upload-v1-0002');
  expect(r.status).toBe(400);
  expect(r.json).toMatchObject({ error: { code: 'validation', reason: 'query_param_unsupported', field: 'after' } });
});

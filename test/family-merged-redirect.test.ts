import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('reveals a real merge target only to owner/admin, with indistinguishable missing-family responses for other roles', async () => {
  const s = await createCard('+12025550181', { assignee_id: 'u_sales' });
  const t = await createCard('+12025550182', { assignee_id: 'u_sales2' });
  const source = s.family.id, target = t.family.id, missing = ulid();
  const path = (id: string) => '/families/' + id;
  const notFound = { status: 404, json: { error: { code: 'not_found', message: 'family not found' } } };
  expect(await req('GET', path(source), 'sales')).toMatchObject({ status: 200, json: { family: { id: source } } });
  expect(await req('GET', path(target), 'sales')).toEqual(notFound);
  const stamp = async (id: string) => (await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(id).first<{updated_at:string}>())!.updated_at;
  expect((await req('POST', path(target)+'/merge', 'admin', { source_family_id: source, expected_updated_at: await stamp(target), source_expected_updated_at: await stamp(source) })).status).toBe(200);
  expect(await env.DB.prepare('SELECT deleted_at, merged_into_id FROM families WHERE id=?1').bind(source).first()).toEqual({ deleted_at: expect.any(String), merged_into_id: target });
  for (const role of ['owner', 'admin'] as const) {
    expect(await req('GET', path(source), role)).toEqual({ status: 409, json: { error: { code: 'conflict', message: 'family merged into '+target }, merged_into: target } });
    expect(await req('GET', path(missing), role)).toEqual(notFound);
    expect(await req('GET', path(target), role)).toMatchObject({ status: 200, json: { family: { id: target } } });
  }
  for (const role of ['coordinator', 'marketing', 'sales', 'teacher'] as const) {
    const absent = await req('GET', path(missing), role);
    expect(absent).toEqual(notFound);
    const merged = await req('GET', path(source), role);
    expect(merged).toEqual(absent);
    expect(JSON.stringify(merged.json)).not.toContain(target);
  }
  for (const role of ['coordinator', 'marketing'] as const) expect(await req('GET', path(target), role)).toMatchObject({ status: 200, json: { family: { id: target } } });
  expect(await req('GET', path(target), 'sales')).toEqual(notFound);
  expect(await req('GET', path(target), 'teacher')).toEqual(notFound);
  expect((await req('GET', '/families', 'teacher')).status).toBe(403);
  expect((await req('GET', path(source), null)).status).toBe(401);
  // Shared scoped lookup also masks a sales write against the previously assigned source.
  expect(await req('PATCH', path(source), 'sales', { expected_updated_at: await stamp(source), next_step: 'Fake follow-up' })).toEqual(notFound);
},120000);

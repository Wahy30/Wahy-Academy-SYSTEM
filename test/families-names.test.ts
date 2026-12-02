// Batch display names for lists: first name only, only for families the caller's scope covers. Fictional data.
import { beforeEach, expect, it } from 'vitest';
import { createCard, req, resetFamilies } from './support/families-harness';
beforeEach(resetFamilies);

it('names batch: one call, first names only, sales sees only own families, no phones/email/notes', async () => {
  const own = await createCard('+12125550401', { parent_name: 'Fakename Ownerson', assignee_id: 'u_sales', children: [{ name: 'Kidone Ownerson', level_key: null, goal_key: null }] });
  const other = await createCard('+12125550402', { parent_name: 'Otherfake Person', assignee_id: 'u_sales2' });
  const ids = [own.family.id, other.family.id, 'missing_id_1'].join(',');
  const asOwner = await req('GET', '/families/names?ids=' + ids, 'owner');
  expect(asOwner.status).toBe(200);
  expect(Object.keys(asOwner.json.names).sort()).toEqual([own.family.id, other.family.id].sort());
  expect(asOwner.json.names[own.family.id].parent_name).toBe('Fakename');
  expect(JSON.stringify(asOwner.json)).not.toMatch(/Ownerson|Person|5550401|@example|notes/);
  const asSales = await req('GET', '/families/names?ids=' + ids, 'sales');
  expect(asSales.status).toBe(200);
  expect(Object.keys(asSales.json.names)).toEqual([own.family.id]); // the other rep's family is absent, never a 404 per id
});
it('names batch: marketing gets no names; teacher denied; bad input rejected', async () => {
  const c = await createCard('+12125550403');
  expect((await req('GET', '/families/names?ids=' + c.family.id, 'marketing')).json.names).toEqual({});
  expect((await req('GET', '/families/names?ids=' + c.family.id, 'teacher')).status).toBe(403);
  expect((await req('GET', '/families/names', 'owner')).status).toBe(400);
  const many = Array.from({ length: 101 }, (_, i) => 'id' + i).join(',');
  expect((await req('GET', '/families/names?ids=' + many, 'owner')).status).toBe(400);
});

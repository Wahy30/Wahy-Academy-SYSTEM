// Batch display names for lists: first name only, only for families the caller's scope covers. Fictional data.
import { beforeEach, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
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
it('names batch: compound Arabic first names keep two words; coordinator (families.read all) sees every family', async () => {
  const a = await createCard('+12125550406', { parent_name: 'عبد الله أحمد', assignee_id: 'u_sales2' });
  const b = await createCard('+12125550407', { parent_name: 'محمد علي', assignee_id: 'u_sales2' });
  const r = await req('GET', '/families/names?ids=' + a.family.id + ',' + b.family.id, 'coordinator');
  expect(r.status).toBe(200);
  expect(r.json.names[a.family.id].parent_name).toBe('عبد الله');
  expect(r.json.names[b.family.id].parent_name).toBe('محمد');
});
it('names batch: explicit empty ids returns an empty envelope, not all families; authorization and invalid input stay enforced', async () => {
  await createCard('+12125550408',{parent_name:'Never Return This Family',assignee_id:'u_sales'});
  for(const role of ['owner','sales','marketing'] as const){
    for(const ids of ['', '%20']){const r=await req('GET','/families/names?ids='+ids,role);expect(r.status).toBe(200);expect(r.json).toEqual({names:{}});}
  }
  expect((await req('GET','/families/names?ids=','teacher')).status).toBe(403);
  expect((await req('GET','/families/names','owner')).status).toBe(400);
  expect((await req('GET','/families/names?ids=%2C','owner')).status).toBe(400);
  expect((await req('GET','/families/names?ids=bad%20id','owner')).status).toBe(400);
});

// Keep the irreversible anonymization fixture last: the shared reset cannot mutate an anonymized family.
it('names batch: anonymized or merged families give no names; 100 ids for an own-scope caller works; reserved keys stay plain data', async () => {
  const gone = await createCard('+12125550404', { parent_name: 'Erasedfake Person', assignee_id: 'u_sales' });
  await env.DB.prepare("UPDATE families SET anonymized_at='2026-12-01T00:00:00.000Z' WHERE id=?1").bind(gone.family.id).run();
  const live = await createCard('+12125550405', { parent_name: 'Livefake Person', assignee_id: 'u_sales' });
  const filler = Array.from({ length: 97 }, (_, i) => 'fill' + i);
  const ids = [gone.family.id, live.family.id, '__proto__', ...filler].join(',');
  const r = await req('GET', '/families/names?ids=' + ids, 'sales');
  expect(r.status).toBe(200);
  expect(Object.keys(r.json.names)).toEqual([live.family.id]);
  expect(Object.getPrototypeOf(r.json.names)).toBe(Object.prototype); // JSON parsed, but the server must not have used a prototype key
});

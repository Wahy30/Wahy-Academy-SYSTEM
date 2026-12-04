// Staging-only owner preview of the parent portal as a fake family. Fictional data, no network, portal switch stays OFF.
import { env } from 'cloudflare:test';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createCard, frt, req as baseReq, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';
const staging: Env = { ...env, APP_ENV: 'staging' };
const prod: Env = { ...env, APP_ENV: 'production' };
const asRole = (e: Env, role: Role | null, body?: unknown) => baseReq('POST', '/portal/preview', role, body, e);
const portal = async (method: string, path: string, e: Env, cookie?: string, body?: unknown) => {
  const res = await call(frt, method, '/api' + path, { body, envOverride: e, headers: cookie ? { cookie } : {} });
  return { status: res.status, json: (await res.json().catch(() => null)) as any, setCookie: res.headers.get('set-cookie') };
};
beforeAll(resetFamilies);
afterAll(async () => { await env.DB.prepare('DELETE FROM portal_sessions').run(); });
it('refuses in production and for every role but owner; creates nothing', async () => {
  await createCard('+12125550991', { email: 'fake.parent@example.test', parent_name: 'Fake Parent' });
  expect((await asRole(prod, 'owner')).status).toBe(404);
  for (const role of ['admin', 'sales', 'coordinator', 'marketing', 'teacher'] as Role[]) expect([401, 403]).toContain((await asRole(staging, role)).status);
  expect((await asRole(staging, null)).status).toBe(401);
  expect((await env.DB.prepare('SELECT COUNT(*) n FROM portal_sessions').first<{ n: number }>())!.n).toBe(0);
});
it('owner on staging gets a portal session for a fake family while the portal switch is OFF; real parent sessions stay blocked', async () => {
  const c = await createCard('+12125550992', { email: 'preview.parent@example.test', parent_name: 'Amina Fake' });
  const r = await call(frt, 'POST', '/api/portal/preview', { role: 'owner', body: { family_id: c.family.id }, envOverride: staging });
  expect(r.status).toBe(200);
  const cookie = /^(__Host-wahy_portal=[^;]+);/.exec(r.headers.get('set-cookie') ?? '')?.[1];
  expect(cookie).toBeTruthy();
  const me = await portal('GET', '/portal/me', staging, cookie);
  expect(me.status).toBe(200);
  expect(me.json.parent_first_name).toBe('Amina');
  for (const ch of me.json.children) expect(Object.keys(ch)).toEqual(['first_name']); // no ids, birth dates or notes reach the browser
  // the same cookie in production is refused (switch OFF there, no preview exemption)
  expect((await portal('GET', '/portal/me', prod, cookie)).status).toBe(404);
  // a user-created session that is NOT marked preview is refused while the switch is OFF, even on staging
  await env.DB.prepare("UPDATE portal_sessions SET created_by = 'user:someone'").run();
  expect((await portal('GET', '/portal/me', staging, cookie)).status).toBe(404);
  await env.DB.prepare("UPDATE portal_sessions SET created_by = 'system:portal'").run();
  expect((await portal('GET', '/portal/me', staging, cookie)).status).toBe(404);
  // the audit trail records the preview
  expect((await env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE entity = 'portal_sessions' AND action = 'preview'").first<{ n: number }>())!.n).toBe(1);
});
it('only fake example.com / example.test families can be previewed', async () => {
  const real = await createCard('+12125550993', { email: 'someone@gmail.com', parent_name: 'Real Looking' });
  expect((await asRole(staging, 'owner', { family_id: real.family.id })).status).toBe(404);
  expect((await asRole(staging, 'owner', { family_id: 1 })).status).toBe(400);
  expect((await asRole(staging, 'owner', { family_id: real.family.id, extra: 1 })).status).toBe(400);
});
it('staff logout ends the preview session and clears the portal cookie; a second preview ends the first', async () => {
  const c = await createCard('+12125550994', { email: 'logout.parent@example.test', parent_name: 'Logout Fake' });
  const open = async () => {
    const r = await call(frt, 'POST', '/api/portal/preview', { role: 'owner', body: { family_id: c.family.id }, envOverride: staging });
    expect(r.status).toBe(200);
    return /^(__Host-wahy_portal=[^;]+);/.exec(r.headers.get('set-cookie') ?? '')![1]!;
  };
  const first = await open(), second = await open();
  expect((await portal('GET', '/portal/me', staging, first)).status).toBe(404); // first preview ended by the second
  expect((await portal('GET', '/portal/me', staging, second)).status).toBe(200);
  const out = await call(frt, 'POST', '/api/auth/logout', { role: 'owner', body: {}, envOverride: staging, headers: { cookie: second } });
  expect(out.status).toBe(200);
  const cookies = out.headers.getSetCookie?.() ?? [out.headers.get('set-cookie') ?? ''];
  expect(cookies.some((x) => /^__Host-wahy_portal=; .*Max-Age=0/.test(x))).toBe(true);
  expect((await portal('GET', '/portal/me', staging, second)).status).toBe(404); // server side session is revoked too
});
it('audit names the revoked session (not the new one) and the logout revoke writes an audit row', async () => {
  await env.DB.prepare('DELETE FROM portal_sessions').run();
  const c = await createCard('+12125550995', { email: 'audit.parent@example.test', parent_name: 'Audit Fake' });
  const open = async () => {
    const r = await call(frt, 'POST', '/api/portal/preview', { role: 'owner', body: { family_id: c.family.id }, envOverride: staging });
    return /^(__Host-wahy_portal=[^;]+);/.exec(r.headers.get('set-cookie') ?? '')![1]!;
  };
  await open();
  const firstId = (await env.DB.prepare('SELECT id FROM portal_sessions').first<{ id: string }>())!.id;
  const second = await open();
  const secondId = (await env.DB.prepare('SELECT id FROM portal_sessions WHERE revoked_at IS NULL').first<{ id: string }>())!.id;
  const rev = await env.DB.prepare("SELECT entity_id FROM audit_log WHERE entity = 'portal_sessions' AND action = 'revoke' AND after_json LIKE '%new_preview%' AND entity_id IN (?1, ?2)").bind(firstId, secondId).all<{ entity_id: string }>();
  expect(rev.results.map((r) => r.entity_id)).toEqual([firstId]);
  await call(frt, 'POST', '/api/auth/logout', { role: 'owner', body: {}, envOverride: staging, headers: { cookie: second } });
  const lg = await env.DB.prepare("SELECT entity_id, after_json FROM audit_log WHERE entity = 'portal_sessions' AND action = 'revoke' AND entity_id = ?1").bind(secondId).all<{ entity_id: string; after_json: string }>();
  expect(lg.results.length).toBe(1);
  expect(lg.results[0]!.after_json).toContain('staff_logout');
});
it('preview family list: owner on staging only, fake example families only, names without contact data', async () => {
  await resetFamilies();
  await createCard('+12125550993', { email: 'list.fake@example.test', parent_name: 'Fake Lister' });
  await createCard('+12125550994', { email: 'real.person@gmail.com', parent_name: 'Real Person' });
  const get = (e: Env, role: Role | null) => call(frt, 'GET', '/api/portal/preview-families', { role: role ?? undefined, envOverride: e });
  expect((await get(prod, 'owner')).status).toBe(404);
  for (const role of ['admin', 'sales', 'coordinator', 'marketing', 'teacher'] as Role[]) expect([401, 403]).toContain((await get(staging, role)).status);
  const r = await get(staging, 'owner');
  expect(r.status).toBe(200);
  const j = (await r.json()) as { families: { id: string; name: string | null; invoices: number }[] };
  expect(j.families.map(f => f.name)).toEqual(['Fake Lister']);
  expect(Object.keys(j.families[0]!).sort()).toEqual(['id', 'invoices', 'name']);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Phase 1 B1 (TASKS.md backlog): createReferral must not link a referrer card outside the caller's row scope.
// Fictional fixtures only (555-01xx numbers).
import { beforeEach, expect, it } from 'vitest';
import { createCard, n, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

it('sales cannot name a referrer card assigned to someone else, and the refusal matches an unknown id', async () => {
  const mine = await createCard('+12125550301');
  const theirs = await createCard('+12125550302', { assignee_id: 'u_sales2' });
  const outOfScope = await req('POST', '/referrals', 'sales', { referrer_family_id: theirs.family.id, referred_family_id: mine.family.id });
  const unknown = await req('POST', '/referrals', 'sales', { referrer_family_id: '01FAKEFAMILYIDNOTREAL00000', referred_family_id: mine.family.id });
  expect(outOfScope).toMatchObject({ status: 400, json: { error: { code: 'validation', message: 'referrer family not found' } } });
  expect(outOfScope).toEqual(unknown);
  expect(await n('SELECT COUNT(*) AS n FROM referrals')).toBe(0);
  expect(await n("SELECT COUNT(*) AS n FROM events WHERE name = 'family.updated' AND payload_json LIKE '%referral%'")).toBe(0);
});

it('sales can link two cards in their own scope; full-scope roles can link any referrer', async () => {
  const a = await createCard('+12125550303');
  const b = await createCard('+12125550304');
  const other = await createCard('+12125550305', { assignee_id: 'u_sales2' });
  const c = await createCard('+12125550306');
  expect((await req('POST', '/referrals', 'sales', { referrer_family_id: a.family.id, referred_family_id: b.family.id })).status).toBe(201);
  expect((await req('POST', '/referrals', 'admin', { referrer_family_id: other.family.id, referred_family_id: c.family.id })).status).toBe(201);
  expect(await n('SELECT COUNT(*) AS n FROM referrals')).toBe(2);
});
